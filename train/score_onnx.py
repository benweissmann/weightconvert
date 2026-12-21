"""Score an exported encoder ONNX file on a split, in eval-nl --preds format.

  python train/score_onnx.py --run <dir with labels.json, tokenizer/> --onnx <file> --split test --out preds.jsonl
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import onnxruntime as ort
from transformers import AutoTokenizer

from common import COUNT, DATA, NONE, geo_mean, load_splits, prep_text, read_jsonl, write_jsonl


def softmax(x):
    e = np.exp(x - x.max(-1, keepdims=True))
    return e / e.sum(-1, keepdims=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--onnx", required=True)
    ap.add_argument("--split", default="test", help="calib, test, eval, or a path to a .jsonl labels file")
    ap.add_argument("--out", required=True)
    ap.add_argument("--bs", type=int, default=64)
    a = ap.parse_args()
    run = Path(a.run)
    lab = json.load(open(run / "labels.json"))
    tok = AutoTokenizer.from_pretrained(run / "tokenizer" if (run / "tokenizer").is_dir() else run)
    so = ort.SessionOptions()
    sess = ort.InferenceSession(a.onnx, so, providers=["CPUExecutionProvider"])
    if a.split.endswith(".jsonl"):
        rows = read_jsonl(Path(a.split))
    else:
        rows = read_jsonl(DATA / "eval.jsonl") if a.split == "eval" else load_splits()[a.split]
    out = []
    t0 = time.time()
    for s in range(0, len(rows), a.bs):
        chunk = rows[s:s + a.bs]
        enc = tok([prep_text(r["input"]) for r in chunk], padding=True, truncation=True,
                  max_length=lab["max_len"], return_tensors="np")
        li, lu, lq = (softmax(x.astype(np.float32)) for x in sess.run(None, {
            "input_ids": enc["input_ids"].astype(np.int64), "attention_mask": enc["attention_mask"].astype(np.int64)}))
        for j, r in enumerate(chunk):
            ii, iu, iq = li[j].argmax(), lu[j].argmax(), lq[j].argmax()
            ing, unit, q = lab["ingredient"][ii], lab["unit"][iu], lab["quantity"][iq]
            shown = ing != NONE and unit != NONE and q != NONE
            p = [float(li[j][ii]), float(lu[j][iu]), float(lq[j][iq])]
            out.append({"id": r.get("id"), "input": r["input"], "ingredient": ing if shown else None, "quantity": float(q) if shown else None,
                        "unit": None if (not shown or unit == COUNT) else unit, "shown": shown,
                        "conf": round(geo_mean(p), 5), "p": [round(x, 5) for x in p]})
    write_jsonl(a.out, out)
    print(json.dumps({"onnx": a.onnx, "mb": round(Path(a.onnx).stat().st_size / 1e6, 1), "rows": len(rows),
                      "seconds": round(time.time() - t0, 1)}))


if __name__ == "__main__":
    main()
