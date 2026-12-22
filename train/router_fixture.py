"""Write tests/fixtures/router-features.json: inputs with encoder and parser outputs and
the feature vector train/router.py computes for them. tests/router-parity.test.mjs checks
that src/router.js computes the same vector, so the browser decides as calibrated.
  python train/router_fixture.py --labels <labels.jsonl> --enc <enc preds> --parser <parser preds> [--n 60]"""
import argparse, json, random
from pathlib import Path
import router as R
from common import Grams, read_jsonl

ap = argparse.ArgumentParser()
for k in ("--labels", "--enc", "--parser"):
    ap.add_argument(k, required=True)
ap.add_argument("--n", type=int, default=60)
a = ap.parse_args()
R.FEATURES = R.FEATURES + R.SIGNALS
grams = Grams()
rows, enc, par = read_jsonl(Path(a.labels)), read_jsonl(Path(a.enc)), read_jsonl(Path(a.parser))
idx = random.Random(5).sample(range(len(rows)), min(a.n, len(rows)))
extra = [("½ cup flour, 0,5 l milk", 0), ("２ cups sugar", 1), ("um like a cup of the sugar wait brown sugar", 2)]
cases = []
for i in idx + [None] * len(extra):
    if i is None:
        text, j = extra.pop(0)
        r, e, p = {"input": text}, enc[idx[j]], par[idx[j]]
    else:
        r, e, p = rows[i], enc[i], par[i]
    x, eg, _ = R.features(r, e, p, grams)
    cases.append({"input": r["input"], "enc": {**{k: e[k] for k in ("ingredient", "shown", "conf")}, "p": e.get("p") or [0, 0, 0], "grams": eg},
                  "par": {k: p.get(k) for k in ("ingredient", "grams", "shown", "conf", "steps", "abstain", "signals")}, "x": x})
out = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "router-features.json"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps({"features": R.FEATURES, "cases": cases}, indent=0, ensure_ascii=False) + "\n")
print(f"wrote {len(cases)} cases to {out}")
