"""Fit the "did you mean" correction weights (src/suggest-model.json).

  node scripts/nl/dym-eval.mjs data/dym/dev.jsonl <model dir> --features m.jsonl
  node scripts/nl/dym-eval.mjs data/dym/dev.jsonl none --features a.jsonl
  (same two for the out-of-database lines of data/nl/free/train-free.jsonl → mn.jsonl, an.jsonl)
  python3 scripts/nl/dym-fit.py m.jsonl,mn.jsonl a.jsonl,an.jsonl

Logistic regression on the development lines only. The extra lines weigh less: the model was trained on them.
The threshold is the lowest one that keeps cross-validated precision at PRECISION on lines the app has no answer for.
"""
import json, sys
import numpy as np

PRECISION = 0.95
FEATURES = ['spelling', 'heard', 'shared', 'worst', 'model', 'lead', 'none', 'elsewhere', 'long']

def fit(X, y, w, l2=0.3):
    A = np.c_[X, np.ones(len(X))]; b = np.zeros(A.shape[1]); R = np.eye(len(b)) * l2; R[-1, -1] = 1e-3
    for _ in range(60):
        p = 1 / (1 + np.exp(-A @ b)); g = A.T @ (w * (p - y)) + R @ b
        b -= np.linalg.solve((A * (w * p * (1 - p))[:, None]).T @ A + R, g)
    return b

def load(paths):
    main, extra = paths.split(',')
    rows = [json.loads(l) for l in open(main)]
    rows = [(r, 1.0) for r in rows] + [(json.loads(l), 0.3) for l in open(extra)]
    X = np.array([r['x'] for r, _ in rows], float); y = np.array([r['y'] for r, _ in rows], float); w = np.array([v for _, v in rows])
    return rows, X, y, w

out, report = {}, {}
for name, paths in zip(['withModel', 'alone'], sys.argv[1:3]):
    rows, X, y, w = load(paths)
    folds = np.random.default_rng(0).permutation(len(y)) % 10
    p = np.zeros(len(y))
    for k in range(10):
        b = fit(X[folds != k], y[folds != k], w[folds != k]); p[folds == k] = 1 / (1 + np.exp(-(X[folds == k] @ b[:-1] + b[-1])))
    use = np.array([v == 1.0 and not r['shown'] for r, v in rows])
    report[name] = []
    for t in np.arange(0.3, 0.96, 0.05):
        s = use & (p >= t)
        report[name].append((round(float(t), 2), int(s.sum()), float(y[s].mean()) if s.any() else 1.0, float(y[s].sum() / y[use].sum())))
    b = fit(X, y, w)
    t = next((t for t, n, pr, _ in report[name] if pr >= PRECISION), 0.9)
    out[name] = {'threshold': t, 'coef': [round(float(v), 4) for v in b[:-1]], 'intercept': round(float(b[-1]), 4)}
    print(name, 'threshold', t); [print('   t=%.2f offered=%d precision=%.3f recall=%.3f' % r) for r in report[name]]
json.dump({'features': FEATURES, **out}, open('src/suggest-model.json', 'w'), indent=1)
