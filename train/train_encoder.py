"""Fine-tune a small encoder with three classification heads (ingredient, unit,
amount) on the synthetic voice data, then export int8 ONNX for the browser.

  python train/train_encoder.py --model jhu-clsp/ettin-encoder-32m --out runs/enc-32m
"""
import argparse
import json
import random
import time
from pathlib import Path

import torch
from torch import nn
from transformers import AutoModel, AutoTokenizer, get_linear_schedule_with_warmup

from common import (COUNT, NONE, UNITS, geo_mean, ingredient_names, load_splits, prep_text,
                    qkey, quantity_vocab, unit_label, write_jsonl)

MAX_LEN = 64


class Parser(nn.Module):
    def __init__(self, base, n_ing, n_unit, n_qty):
        super().__init__()
        self.base = base
        h = base.config.hidden_size
        self.drop = nn.Dropout(0.1)
        self.ing = nn.Linear(h, n_ing)
        self.unit = nn.Linear(h, n_unit)
        self.qty = nn.Linear(h, n_qty)

    def forward(self, input_ids, attention_mask):
        hidden = self.base(input_ids=input_ids, attention_mask=attention_mask).last_hidden_state
        m = attention_mask.unsqueeze(-1).to(hidden.dtype)
        pooled = self.drop((hidden * m).sum(1) / m.sum(1).clamp(min=1))
        return self.ing(pooled), self.unit(pooled), self.qty(pooled)


def encode_labels(rows, ing_idx, unit_idx, qty_idx):
    ys = []
    for r in rows:
        ing = r.get("ingredient") or NONE
        q = qkey(r.get("quantity")) if r.get("ingredient") else NONE
        ys.append((ing_idx[ing], unit_idx[unit_label(r)], qty_idx.get(q, -100)))  # -100: amount outside vocab
    return torch.tensor(ys)


def batches(n, bs, shuffle):
    idx = list(range(n))
    if shuffle:
        random.shuffle(idx)
    for i in range(0, n, bs):
        yield idx[i:i + bs]


@torch.no_grad()
def predict(model, tok, rows, labels, device, bs=128):
    ing_l, unit_l, qty_l = labels
    model.eval()
    out = []
    for b in batches(len(rows), bs, False):
        enc = tok([prep_text(rows[i]["input"]) for i in b], padding=True, truncation=True,
                  max_length=MAX_LEN, return_tensors="pt").to(device)
        li, lu, lq = (x.float().softmax(-1) for x in model(enc["input_ids"], enc["attention_mask"]))
        for j, i in enumerate(b):
            pi, ii = li[j].max(0)
            pu, iu = lu[j].max(0)
            pq, iq = lq[j].max(0)
            ing, unit, q = ing_l[ii], unit_l[iu], qty_l[iq]
            shown = ing != NONE and unit != NONE and q != NONE
            out.append({
                "id": rows[i]["id"],
                "ingredient": ing if shown else None,
                "quantity": float(q) if shown else None,
                "unit": None if (not shown or unit == COUNT) else unit,
                "shown": shown,
                "conf": round(geo_mean([pi.item(), pu.item(), pq.item()]), 5),
                "p": [round(pi.item(), 5), round(pu.item(), 5), round(pq.item(), 5)],
            })
    return out


def exact_rate(preds, rows):
    ok = 0
    for p, r in zip(preds, rows):
        if r.get("ingredient") is None:
            ok += not p["shown"]
        else:
            ok += (p["shown"] and p["ingredient"] == r["ingredient"] and p["unit"] == r.get("unit")
                   and qkey(p["quantity"]) == qkey(r["quantity"]))
    return ok / len(rows)


def export_onnx(model, tok, out_dir, device, base_name):
    """fp32 ONNX, then dynamic int8 weights. Returns file sizes in MB.

    Exports from a fresh CPU copy with eager attention: on CUDA, transformers may swap in
    hub kernels (e.g. a CUDA-only rotary op) that stay attached after .to("cpu") and break tracing.
    """
    from onnxruntime.quantization import QuantType, quantize_dynamic
    state = {k: v.detach().cpu().float() for k, v in model.state_dict().items()}
    base = AutoModel.from_pretrained(base_name, attn_implementation="eager")
    model = Parser(base, model.ing.out_features, model.unit.out_features, model.qty.out_features)
    model.load_state_dict(state)
    model.eval()
    enc = tok(["two cups of flour"], return_tensors="pt")
    fp32 = out_dir / "model.onnx"
    torch.onnx.export(model, (enc["input_ids"], enc["attention_mask"]), str(fp32),
                      input_names=["input_ids", "attention_mask"], output_names=["ingredient", "unit", "quantity"],
                      dynamic_axes={"input_ids": {0: "b", 1: "t"}, "attention_mask": {0: "b", 1: "t"}},
                      opset_version=17, dynamo=False)
    q8 = out_dir / "model.int8.onnx"
    quantize_dynamic(str(fp32), str(q8), weight_type=QuantType.QInt8)
    return {"fp32_mb": round(fp32.stat().st_size / 1e6, 1), "int8_mb": round(q8.stat().st_size / 1e6, 1)}


def check_onnx(path, tok, rows, torch_preds, labels):
    """Run the int8 model on test rows and report agreement with PyTorch."""
    import numpy as np
    import onnxruntime as ort
    sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
    agree = 0
    t0 = time.time()
    for r, p in zip(rows, torch_preds):
        enc = tok([prep_text(r["input"])], truncation=True, max_length=MAX_LEN, return_tensors="np")
        li, lu, lq = sess.run(None, {"input_ids": enc["input_ids"].astype(np.int64),
                                     "attention_mask": enc["attention_mask"].astype(np.int64)})
        ing = labels[0][int(li[0].argmax())]
        agree += (ing if ing != NONE else None) == p["ingredient"]
    return {"int8_ingredient_agreement": round(agree / len(rows), 4),
            "cpu_ms_per_utterance": round(1000 * (time.time() - t0) / len(rows), 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--bs", type=int, default=32)
    ap.add_argument("--lr", type=float, default=5e-5)
    ap.add_argument("--head-lr", type=float, default=1e-3)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--no-export", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="debug: use only N training rows")
    ap.add_argument("--repeat-free", type=int, default=1, help="repeat free-form rows (source free-*) N times in training")
    a = ap.parse_args()

    random.seed(a.seed)
    torch.manual_seed(a.seed)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    splits = load_splits()
    train = splits["train"][: a.limit] if a.limit else splits["train"]
    train = train + [r for r in train if str(r.get("source", "")).startswith("free-")] * (a.repeat_free - 1)

    ing_l = [NONE] + ingredient_names()
    unit_l = [NONE, COUNT] + UNITS
    qty_l = quantity_vocab(splits["train"])
    labels = (ing_l, unit_l, qty_l)
    idx = [{k: i for i, k in enumerate(l)} for l in labels]
    json.dump({"ingredient": ing_l, "unit": unit_l, "quantity": qty_l, "max_len": MAX_LEN,
               "lowercase": True, "base": a.model}, open(out / "labels.json", "w"), ensure_ascii=False)

    tok = AutoTokenizer.from_pretrained(a.model)
    base = AutoModel.from_pretrained(a.model)
    model = Parser(base, len(ing_l), len(unit_l), len(qty_l)).to(device)
    n_params = sum(p.numel() for p in model.parameters())

    y = encode_labels(train, *idx)
    heads = [p for n, p in model.named_parameters() if not n.startswith("base.")]
    opt = torch.optim.AdamW([{"params": model.base.parameters(), "lr": a.lr},
                             {"params": heads, "lr": a.head_lr}], weight_decay=0.01)
    steps = a.epochs * ((len(train) + a.bs - 1) // a.bs)
    sched = get_linear_schedule_with_warmup(opt, int(0.06 * steps), steps)
    ce = nn.CrossEntropyLoss(ignore_index=-100)
    use_amp = device == "cuda" and torch.cuda.is_bf16_supported()

    log = []
    best = (-1, None)
    t0 = time.time()
    for ep in range(a.epochs):
        model.train()
        tot = 0.0
        for b in batches(len(train), a.bs, True):
            enc = tok([prep_text(train[i]["input"]) for i in b], padding=True, truncation=True,
                      max_length=MAX_LEN, return_tensors="pt").to(device)
            yb = y[b].to(device)
            with torch.autocast("cuda", dtype=torch.bfloat16, enabled=use_amp):
                li, lu, lq = model(enc["input_ids"], enc["attention_mask"])
            loss = ce(li.float(), yb[:, 0]) + ce(lu.float(), yb[:, 1]) + ce(lq.float(), yb[:, 2])
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            opt.zero_grad()
            tot += loss.item() * len(b)
        calib_preds = predict(model, tok, splits["calib"], labels, device)
        acc = exact_rate(calib_preds, splits["calib"])
        log.append({"epoch": ep + 1, "loss": round(tot / len(train), 4), "calib_exact": round(acc, 4),
                    "elapsed_s": round(time.time() - t0)})
        print(json.dumps(log[-1]), flush=True)
        if acc > best[0]:  # choose the epoch on calibration data, never on test
            best = (acc, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()})

    model.load_state_dict(best[1])
    write_jsonl(out / "preds-calib.jsonl", predict(model, tok, splits["calib"], labels, device))
    test_preds = predict(model, tok, splits["test"], labels, device)
    write_jsonl(out / "preds-test.jsonl", test_preds)
    summary = {"model": a.model, "params_m": round(n_params / 1e6, 1), "train_rows": len(train),
               "best_calib_exact": round(best[0], 4), "test_exact": round(exact_rate(test_preds, splits["test"]), 4),
               "train_seconds": round(time.time() - t0), "log": log}
    tok.save_pretrained(out / "tokenizer")
    json.dump(summary, open(out / "summary.json", "w"), indent=2)
    if not a.no_export:
        try:
            summary["onnx"] = export_onnx(model, tok, out, device, a.model)
            summary["onnx"].update(check_onnx(out / "model.int8.onnx", tok, splits["test"][:300], test_preds[:300], labels))
        except Exception as e:  # keep the accuracy results even if export breaks
            summary["onnx"] = {"error": repr(e)[:500]}
            torch.save(best[1], out / "weights.pt")
        json.dump(summary, open(out / "summary.json", "w"), indent=2)
    print(json.dumps({k: v for k, v in summary.items() if k != "log"}), flush=True)


if __name__ == "__main__":
    main()
