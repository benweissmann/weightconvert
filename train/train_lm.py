"""Fine-tune a small causal LM to turn an utterance into JSON
{"quantity", "unit", "ingredient"}, then predict calib and test.

  python train/train_lm.py --model HuggingFaceTB/SmolLM2-135M-Instruct --out runs/smollm2-135m
"""
import argparse
import json
import math
import random
import time
from pathlib import Path

import torch
from transformers import AutoModelForCausalLM, AutoTokenizer, get_cosine_schedule_with_warmup

from common import Snapper, ingredient_names, load_splits, write_jsonl

PROMPT = "Convert the baking request to JSON.\nRequest: {input}\nJSON:"


def target(r):
    if r.get("ingredient") is None:
        return ' {"ingredient": null}'
    return " " + json.dumps({"quantity": r["quantity"], "unit": r.get("unit"), "ingredient": r["ingredient"]},
                            ensure_ascii=False)


def build(tok, rows, max_len=96):
    items = []
    for r in rows:
        p = tok(PROMPT.format(input=r["input"]), add_special_tokens=False)["input_ids"]
        t = tok(target(r), add_special_tokens=False)["input_ids"] + [tok.eos_token_id]
        ids = (p + t)[:max_len]
        items.append((ids, ([-100] * len(p) + t)[:max_len]))
    return items


def collate(items, pad):
    n = max(len(i) for i, _ in items)
    ids = torch.full((len(items), n), pad)
    lab = torch.full((len(items), n), -100)
    att = torch.zeros((len(items), n), dtype=torch.long)
    for k, (i, l) in enumerate(items):
        ids[k, :len(i)] = torch.tensor(i)
        lab[k, :len(l)] = torch.tensor(l)
        att[k, :len(i)] = 1
    return ids, att, lab


def parse_json(text):
    text = text.strip().split("\n")[0]
    end = text.find("}")
    try:
        return json.loads(text[: end + 1]) if end >= 0 else None
    except json.JSONDecodeError:
        return None


@torch.no_grad()
def predict(model, tok, rows, device, snap, bs=64):
    model.eval()
    tok.padding_side = "left"
    out = []
    for s in range(0, len(rows), bs):
        chunk = rows[s:s + bs]
        enc = tok([PROMPT.format(input=r["input"]) for r in chunk], return_tensors="pt", padding=True,
                  add_special_tokens=False).to(device)
        gen = model.generate(**enc, max_new_tokens=48, do_sample=False, pad_token_id=tok.pad_token_id,
                             eos_token_id=tok.eos_token_id, output_scores=True, return_dict_in_generate=True)
        seqs = gen.sequences[:, enc["input_ids"].shape[1]:]
        # mean log-prob of generated tokens: a confidence score for the router
        logp = torch.stack([sc.float().log_softmax(-1) for sc in gen.scores], 1)
        tok_lp = logp.gather(-1, seqs.unsqueeze(-1)).squeeze(-1)
        for j, r in enumerate(chunk):
            mask = seqs[j] != tok.pad_token_id
            conf = math.exp(tok_lp[j][mask].mean().item()) if mask.any() else 0.0
            text = tok.decode(seqs[j], skip_special_tokens=True)
            obj = parse_json(text) or {}
            ing, sim = snap(obj.get("ingredient"))
            q = obj.get("quantity")
            shown = ing is not None and isinstance(q, (int, float))
            out.append({"id": r["id"], "ingredient": ing if shown else None, "quantity": q if shown else None,
                        "unit": obj.get("unit") if shown else None, "shown": shown,
                        "conf": round(conf * sim, 5), "raw": text})
    tok.padding_side = "right"
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--bs", type=int, default=32)
    ap.add_argument("--lr", type=float, default=1e-4)
    ap.add_argument("--seed", type=int, default=13)
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()

    random.seed(a.seed)
    torch.manual_seed(a.seed)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    device = "cuda" if torch.cuda.is_available() else "cpu"
    dtype = torch.bfloat16 if device == "cuda" and torch.cuda.is_bf16_supported() else torch.float32
    splits = load_splits()
    train = splits["train"][: a.limit] if a.limit else splits["train"]
    snap = Snapper(ingredient_names())

    tok = AutoTokenizer.from_pretrained(a.model)
    if tok.pad_token_id is None:
        tok.pad_token = tok.eos_token
    tok.padding_side = "right"
    model = AutoModelForCausalLM.from_pretrained(a.model, dtype=dtype).to(device)
    n_params = sum(p.numel() for p in model.parameters())

    items = build(tok, train)
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.0)
    steps = a.epochs * math.ceil(len(items) / a.bs)
    sched = get_cosine_schedule_with_warmup(opt, int(0.05 * steps), steps)
    t0 = time.time()
    log = []
    for ep in range(a.epochs):
        model.train()
        random.shuffle(items)
        tot = 0.0
        for s in range(0, len(items), a.bs):
            ids, att, lab = (x.to(device) for x in collate(items[s:s + a.bs], tok.pad_token_id))
            loss = model(input_ids=ids, attention_mask=att, labels=lab).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            opt.zero_grad()
            tot += loss.item()
        log.append({"epoch": ep + 1, "loss": round(tot / math.ceil(len(items) / a.bs), 4),
                    "elapsed_s": round(time.time() - t0)})
        print(json.dumps(log[-1]), flush=True)

    t1 = time.time()
    for split in ("calib", "test"):
        write_jsonl(out / f"preds-{split}.jsonl", predict(model, tok, splits[split], device, snap))
    summary = {"model": a.model, "params_m": round(n_params / 1e6, 1), "train_rows": len(train),
               "train_seconds": round(t1 - t0), "predict_seconds": round(time.time() - t1),
               "bf16_mb": round(n_params * 2 / 1e6, 1), "q4_mb_estimate": round(n_params * 0.56 / 1e6, 1),
               "log": log}
    model.save_pretrained(out / "model", safe_serialization=True)
    tok.save_pretrained(out / "model")
    json.dump(summary, open(out / "summary.json", "w"), indent=2)
    print(json.dumps({k: v for k, v in summary.items() if k != "log"}), flush=True)


if __name__ == "__main__":
    main()
