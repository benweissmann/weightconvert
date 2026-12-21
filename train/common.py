"""Shared data loading and label maps for the training scripts.

Labels come from data/nl/*-synth.jsonl (see scripts/nl/assemble.mjs). Every
script writes predictions in the format scripts/nl/eval-nl.mjs --preds reads:
{"id", "ingredient", "quantity", "unit", "shown", "conf"}.
"""
import difflib
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

UNITS = ["cup", "tablespoon", "teaspoon", "stick", "gram", "kilogram", "ounce", "pound",
         "milliliter", "liter", "fluid_ounce", "pint", "quart"]
NONE = "__none__"    # nothing to show (not food, not in the database)
COUNT = "__count__"  # whole items, no unit ("two eggs")


_TBSP = re.compile(r"(?<![A-Za-z'\u2019])T\.?(?![A-Za-z])")
_TSP = re.compile(r"(?<![A-Za-z'\u2019])t\.?(?![A-Za-z])")


def prep_text(text):
    """Spell out "T" (tablespoon) and "t" (teaspoon) before lowercasing, which
    would otherwise merge them. Must match prepText in src/encoder.js."""
    return _TSP.sub("tsp", _TBSP.sub("tbsp", text)).lower()


def read_jsonl(path):
    with open(path, encoding="utf8") as f:
        return [json.loads(line) for line in f if line.strip()]


def write_jsonl(path, rows):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf8") as f:
        for r in rows:
            f.write(json.dumps(r, ensure_ascii=False) + "\n")


def load_splits():
    return {s: read_jsonl(DATA / "nl" / f"{s}-synth.jsonl") for s in ("train", "calib", "test")}


def ingredient_names():
    return [i["name"] for i in json.load(open(DATA / "ingredients.json", encoding="utf8"))]


def qkey(q):
    return None if q is None else f"{float(q):.4f}".rstrip("0").rstrip(".")


def quantity_vocab(train_rows):
    """Amounts the encoder can output: every amount in training plus a grid of
    common kitchen amounts. Amounts outside it are left to the parser."""
    vals = set()
    fracs = [0, 1 / 8, 1 / 4, 1 / 3, 3 / 8, 1 / 2, 5 / 8, 2 / 3, 3 / 4, 7 / 8]
    for whole in range(0, 13):
        for fr in fracs:
            if whole + fr > 0:
                vals.add(qkey(whole + fr))
    for n in list(range(13, 31)) + list(range(35, 101, 5)) + list(range(110, 501, 10)) + list(range(550, 1001, 50)):
        vals.add(qkey(n))
    for r in train_rows:
        if r.get("quantity") is not None:
            vals.add(qkey(r["quantity"]))
    return [NONE] + sorted(vals, key=float)


def unit_label(row):
    if row.get("ingredient") is None:
        return NONE
    return COUNT if row.get("unit") in (None, "each") else row["unit"]


class Snapper:
    """Snap free text to the closest database ingredient name."""

    def __init__(self, names):
        self.names = names
        self.lower = {n.lower(): n for n in names}

    def __call__(self, text):
        if text is None:
            return None, 0.0
        t = str(text).strip().lower()
        if t in self.lower:
            return self.lower[t], 1.0
        m = difflib.get_close_matches(t, list(self.lower), n=1, cutoff=0.6)
        if not m:
            return None, 0.0
        return self.lower[m[0]], difflib.SequenceMatcher(None, t, m[0]).ratio()


def geo_mean(ps):
    return math.exp(sum(math.log(max(p, 1e-9)) for p in ps) / len(ps))


class Grams:
    """Python port of scripts/nl/label.mjs gramsFor."""

    def __init__(self):
        self.ing = {i["name"]: i for i in json.load(open(DATA / "ingredients.json", encoding="utf8"))}
        units = json.load(open(DATA / "units.json", encoding="utf8"))["lookup"]
        self.unit = {}
        for u in units.values():
            self.unit.setdefault(u["canonical"], u)

    def __call__(self, ingredient, quantity, unit):
        if ingredient is None or quantity is None or ingredient not in self.ing:
            return None
        i = self.ing[ingredient]
        if unit is None:
            return round(quantity * i["gramsEach"], 2) if i.get("perItem") else None
        u = self.unit.get(unit)
        if not u:
            return None
        if u.get("massG"):
            return round(quantity * u["massG"], 2)
        if u.get("ml") and i.get("gPerMl"):
            return round(quantity * u["ml"] * i["gPerMl"], 2)
        return None


def grams_ok(pred_grams, label):
    """eval-nl's rule: within 5%; an out-of-db row is right only when nothing is shown."""
    if label.get("ingredient") is None or label.get("grams") is None:
        return pred_grams is None
    return pred_grams is not None and abs(pred_grams - label["grams"]) / label["grams"] <= 0.05
