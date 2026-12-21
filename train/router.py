"""Learned router: for each utterance, show the encoder's answer, show the
parser's answer, or ask the user ("did you mean ...?").

It replaces the hand-set confidence cutoff in main.js. Two small logistic models
estimate P(encoder answer is right) and P(parser answer is right) from features
both pipelines already produce. The router shows the more likely answer when
that probability clears a threshold, and asks otherwise. The threshold is set on
calibration data (cross-validated) to hit a target precision on shown answers;
the test split is only scored.

  python train/router.py --enc-calib E.jsonl --enc-test E.jsonl --parser-calib P.jsonl --parser-test P.jsonl \
      --out src/router.json [--target 0.99]

Logistic regression keeps the browser side to a dot product (src/router.json).
"""
import argparse
import json
import re
import math
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold

from common import DATA, Grams, grams_ok, read_jsonl

FEATURES = ["enc_p_ing", "enc_p_unit", "enc_p_qty", "enc_logit_conf", "enc_shown",
            "par_shown", "par_conf", "par_steps", "same_ing", "same_grams", "words", "has_digit"]
# Evidence the parser reports about its own answer (parsers with `signals`, PR 4 on).
SIGNALS = ["par_abstain", "sig_exact", "sig_multi_measure", "sig_unknown_after", "sig_rivals",
           "sig_corrected", "sig_typed_shape", "sig_unexplained", "comma_decimal",
           "sig_shortfix", "par_band_mid", "par_band_low"]


def signal_features(text, p):
    """Mirror of signalFeatures in src/router.js."""
    s = p.get("signals") or {}
    return {
        "par_abstain": float(p.get("abstain") is not None),
        "sig_exact": float(s.get("matchTier") == "exact"),
        "sig_multi_measure": float((s.get("measures") or 0) > 1),
        "sig_unknown_after": float((s.get("unknownAfterAmount") or 0) > 0),
        "sig_rivals": float((s.get("rivals") or 0) > 0),
        "sig_corrected": float(bool(s.get("corrected"))),
        "sig_typed_shape": float(bool(s.get("typedShape"))),
        "sig_unexplained": min((s.get("unexplainedBefore") or 0) + (s.get("unexplainedAfter") or 0), 5) / 5,
        "comma_decimal": float(re.search(r"[0-9],[0-9]", text) is not None),
        "sig_shortfix": float(str(s.get("evidence") or "").endswith(":shortfix")),
        "par_band_mid": float(0.5 <= (p.get("conf") or 0) < 0.85),
        "par_band_low": float(0.15 <= (p.get("conf") or 0) < 0.5),
    }


def logit(p):
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def features(row, e, p, grams):
    eg = grams(e["ingredient"], e["quantity"], e["unit"]) if e["shown"] else None
    pg = p["grams"] if p["shown"] else None
    same_g = eg is not None and pg is not None and abs(eg - pg) <= 0.05 * max(eg, pg)
    pe = e.get("p") or [0, 0, 0]
    f = {
        "enc_p_ing": pe[0], "enc_p_unit": pe[1], "enc_p_qty": pe[2], "enc_logit_conf": logit(e["conf"]),
        "enc_shown": float(e["shown"]), "par_shown": float(p["shown"]), "par_conf": p["conf"],
        "par_steps": min(p.get("steps", 0), 5) / 5, "same_ing": float(e["ingredient"] is not None
                                                                     and e["ingredient"] == p["ingredient"]),
        "same_grams": float(same_g), "words": min(len(row["input"].split()), 30) / 30,
        "has_digit": float(re.search(r"[0-9]", row["input"]) is not None),
        **signal_features(row["input"], p),
    }
    return [f[k] for k in FEATURES], eg, pg


def build(labels, enc, par, grams, known):
    """known: ingredient names the encoder can output. If the parser names one the
    encoder doesn't know (added to the database after training), the encoder
    answer is dropped for that input: it can only be a guess at a sibling."""
    key = lambda x: x.get("id") or x["input"]
    E = {key(x): x for x in enc}
    P = {key(x): x for x in par}
    X, y_enc, y_par, cand = [], [], [], []
    for r in labels:
        e, p = E[key(r)], P[key(r)]
        f, eg, pg = features(r, e, p, grams)
        if p["shown"] and p["ingredient"] and p["ingredient"] not in known:
            eg = None
        X.append(f)
        # "right" means the shown answer is within 5%; an out-of-db row has no right answer to show
        y_enc.append(int(eg is not None and grams_ok(eg, r)))
        y_par.append(int(pg is not None and grams_ok(pg, r)))
        cand.append((eg, pg))
    return np.array(X), np.array(y_enc), np.array(y_par), cand


def fit(X, y):
    return LogisticRegression(max_iter=2000).fit(X, y)


def decide(pe, pp, cand, thr, margin=0.0):
    """Return per row: 'enc' | 'par' | 'ask', and the chosen probability.
    The encoder overrides a parser answer only when it is more likely right by
    `margin`; this protects inputs the parser already handles."""
    out = []
    for a, b, (eg, pg) in zip(pe, pp, cand):
        a = a if eg is not None else 0.0
        b = b if pg is not None else 0.0
        src, prob = ("enc", a) if a >= b + (margin if pg is not None else 0.0) else ("par", b)
        out.append((src if prob >= thr else "ask", prob))
    return out


def score(labels, choice, cand):
    shown = right = 0
    for r, (src, _), (eg, pg) in zip(labels, choice, cand):
        if src == "ask":
            continue
        shown += 1
        right += grams_ok(eg if src == "enc" else pg, r)
    n = len(labels)
    in_db = sum(r.get("ingredient") is not None for r in labels)
    answered_right = sum(grams_ok(eg if s == "enc" else pg, r) for r, (s, _), (eg, pg) in zip(labels, choice, cand)
                         if s != "ask" and r.get("ingredient") is not None)
    par_right = [grams_ok(pg, r) for r, (eg, pg) in zip(labels, cand)]
    par_right = [ok and pg is not None for ok, (eg, pg) in zip(par_right, cand)]
    reg_wrong = sum(pr and s != "ask" and not grams_ok(eg if s == "enc" else pg, r)
                    for r, pr, (s, _), (eg, pg) in zip(labels, par_right, choice, cand))
    reg_ask = sum(pr and s == "ask" for pr, (s, _) in zip(par_right, choice))
    npr = max(sum(par_right), 1)
    return {"rows": n, "shown": shown, "coverage": round(shown / n, 4),
            "parser_right": sum(par_right), "parser_right_now_wrong": reg_wrong,
            "parser_right_now_wrong_rate": round(reg_wrong / npr, 4),
            "parser_right_now_ask_rate": round(reg_ask / npr, 4),
            "precision": round(right / shown, 4) if shown else None,
            "wrong_shown_rate": round((shown - right) / n, 4),
            "in_db_answered_right": round(answered_right / in_db, 4),
            "by_source": {s: sum(c[0] == s for c in choice) for s in ("enc", "par", "ask")}}


def pick_threshold(X, ye, yp, cand, labels, target, max_regress, safety=1.0, max_ask=1.0, seed=13):
    """Cross-validated probabilities on calibration data, then the lowest threshold
    whose precision on shown answers reaches the target."""
    pe, pp = np.zeros(len(X)), np.zeros(len(X))
    strat = ye * 2 + yp
    for tr, va in StratifiedKFold(5, shuffle=True, random_state=seed).split(X, strat):
        pe[va] = fit(X[tr], ye[tr]).predict_proba(X[va])[:, 1]
        pp[va] = fit(X[tr], yp[tr]).predict_proba(X[va])[:, 1]
    curve = []
    for margin in (0.0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8):
        for thr in np.round(np.arange(0.30, 0.996, 0.005), 3):
            s = score(labels, decide(pe, pp, cand, thr, margin), cand)
            curve.append({"threshold": float(thr), "margin": margin,
                          **{k: s[k] for k in ("coverage", "precision", "parser_right_now_wrong_rate",
                                               "wrong_shown_rate", "in_db_answered_right")}})
    # "No worse than now": never show more wrong answers than the parser alone does.
    # Checked separately for typed and spoken-style rows, so one can't hide the other.
    groups = {g: [i for i, r in enumerate(labels) if ("typed" in r.get("tags", [])) == (g == "typed")]
              for g in ("typed", "voice")}

    def wrong_rate(idx, choice):
        sub = [labels[i] for i in idx]
        return score(sub, [choice[i] for i in idx], [cand[i] for i in idx])["wrong_shown_rate"]

    par_choice = [("par" if p is not None else "ask", 1) for _, p in cand]
    par_wrong = {g: wrong_rate(idx, par_choice) for g, idx in groups.items() if idx}
    for c in curve:
        ch = decide(pe, pp, cand, c["threshold"], c["margin"])
        # safety < 1 leaves room for calibration noise: the router must beat the parser
        # alone by that factor on calibration data, in each group.
        c["no_worse"] = all(wrong_rate(groups[g], ch) <= safety * w for g, w in par_wrong.items())
        s = score(labels, ch, cand)
        c["parser_right_now_ask_rate"] = s["parser_right_now_ask_rate"]
    ok = [c for c in curve if c["precision"] is not None and c["precision"] >= target
          and c["parser_right_now_wrong_rate"] <= max_regress and c["no_worse"]
          and c["parser_right_now_ask_rate"] <= max_ask]
    if not ok:
        raise SystemExit("no threshold meets the constraints on calibration data; loosen them or keep the model off")
    best = max(ok, key=lambda c: (c["in_db_answered_right"], -c["margin"]))
    return best["threshold"], best["margin"], curve


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--enc-calib", required=True)
    ap.add_argument("--enc-test", required=True)
    ap.add_argument("--parser-calib", required=True)
    ap.add_argument("--parser-test", required=True)
    ap.add_argument("--target", type=float, default=0.99)
    ap.add_argument("--max-regress", type=float, default=0.002,
                    help="max share of parser-right inputs that may now show a wrong answer (on calibration data)")
    ap.add_argument("--typed-enc", help="encoder preds on data/eval.jsonl (typed test set)")
    ap.add_argument("--typed-parser", help="parser preds on data/eval.jsonl")
    ap.add_argument("--labels", required=True, help="the encoder's labels.json")
    ap.add_argument("--out", required=True)
    ap.add_argument("--report", help="also write the evaluation report here")
    ap.add_argument("--safety", type=float, default=1.0,
                    help="router wrong-shown rate must be at most this times the parser's, per group, on calibration data")
    ap.add_argument("--max-ask", type=float, default=1.0,
                    help="max share of parser-right inputs that may now ask instead (on calibration data)")
    ap.add_argument("--signals", action="store_true", help="also use the parser's own evidence signals")
    ap.add_argument("--extra", action="append", default=[],
                    help="another test set to report: name=labels.jsonl,enc.jsonl,parser.jsonl")
    a = ap.parse_args()
    global FEATURES
    if a.signals:
        FEATURES = FEATURES + SIGNALS
    grams = Grams()
    ap_labels = json.load(open(a.labels))
    known = set(ap_labels["ingredient"])
    calib = read_jsonl(DATA / "nl" / "calib-synth.jsonl")
    test = read_jsonl(DATA / "nl" / "test-synth.jsonl")
    Xc, yec, ypc, cc = build(calib, read_jsonl(a.enc_calib), read_jsonl(a.parser_calib), grams, known)
    Xt, yet, ypt, ct = build(test, read_jsonl(a.enc_test), read_jsonl(a.parser_test), grams, known)

    thr, margin, curve = pick_threshold(Xc, yec, ypc, cc, calib, a.target, a.max_regress, a.safety, a.max_ask)
    me, mp = fit(Xc, yec), fit(Xc, ypc)
    choice = decide(me.predict_proba(Xt)[:, 1], mp.predict_proba(Xt)[:, 1], ct, thr, margin)
    baselines = {
        "encoder_always": score(test, [("enc" if e is not None else "ask", 1) for e, _ in ct], ct),
        "parser_always": score(test, [("par" if p is not None else "ask", 1) for _, p in ct], ct),
    }
    calib_best = next(c for c in curve if c["threshold"] == thr and c["margin"] == margin)
    report = {"calib_cv": calib_best, "target_precision": a.target, "max_regress": a.max_regress, "safety": a.safety, "max_ask": a.max_ask, "threshold": thr, "margin": margin,
              "test": score(test, choice, ct), "baselines_test": baselines}
    if a.typed_enc:
        typed = read_jsonl(DATA / "eval.jsonl")
        Xy, _, _, cy = build(typed, read_jsonl(a.typed_enc), read_jsonl(a.typed_parser), grams, known)
        ch = decide(me.predict_proba(Xy)[:, 1], mp.predict_proba(Xy)[:, 1], cy, thr, margin)
        report["typed_eval"] = score(typed, ch, cy)
        report["baselines_typed_eval"] = {
            "parser_always": score(typed, [("par" if p is not None else "ask", 1) for _, p in cy], cy)}
    for spec in a.extra:
        name, files = spec.split("=", 1)
        lab_f, enc_f, par_f = files.split(",")
        rows = read_jsonl(Path(lab_f))
        Xx, _, _, cx = build(rows, read_jsonl(enc_f), read_jsonl(par_f), grams, known)
        ch = decide(me.predict_proba(Xx)[:, 1], mp.predict_proba(Xx)[:, 1], cx, thr, margin)
        report[name] = score(rows, ch, cx)
        report["baselines_" + name] = {
            "parser_always": score(rows, [("par" if p is not None else "ask", 1) for _, p in cx], cx),
            "encoder_always": score(rows, [("enc" if e is not None else "ask", 1) for e, _ in cx], cx)}
    # Calibrated against a parser with evidence signals: the app ignores this router
    # (parser alone) if it runs a parser without them.
    requires_signals = any(p.get("signals") for p in read_jsonl(a.parser_calib))
    model = {"features": FEATURES, "requires_parser_signals": requires_signals, "threshold": thr, "margin": margin, "encoder_base": ap_labels.get("base"),
             "known_ingredients": sorted(known - {"__none__"}),
             "encoder": {"coef": me.coef_[0].round(5).tolist(), "intercept": round(float(me.intercept_[0]), 5)},
             "parser": {"coef": mp.coef_[0].round(5).tolist(), "intercept": round(float(mp.intercept_[0]), 5)}}
    Path(a.out).write_text(json.dumps(model, indent=1) + "\n")
    if a.report:
        Path(a.report).write_text(json.dumps(report, indent=1) + "\n")
    print(json.dumps(report, indent=1))


if __name__ == "__main__":
    main()
