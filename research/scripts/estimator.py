"""Calibrate-then-vote estimator (the simpler of the plan's two estimators).
Unit of evidence: one value per (ingredient, origin cluster) = median over the cluster's sources of each
source's median log g/mL. Each cluster gets a per-group bias and noise learned against King Arthur on
training items only, shrunk toward the cluster's overall values."""
import numpy as np, pandas as pd

PRIOR_SIGMA = 0.10   # noise assumed for a cluster with no King Arthur overlap
K_BIAS, K_SIG = 3.0, 5.0

def cluster_values(ev):
    s = ev.groupby(['entry', 'cluster', 'source_id', 'group']).agg(y=('y', 'median'), tier=('tier', 'min'), n=('y', 'size')).reset_index()
    c = s.groupby(['entry', 'cluster', 'group']).agg(y=('y', 'median'), tier=('tier', 'min'), n=('n', 'sum')).reset_index()
    return c

def fit(cv, truth):
    """cv: cluster_values; truth: Series entry -> log KA g/mL (training items only)."""
    t = cv[cv.entry.isin(truth.index)].copy()
    t['r'] = t.y - t.entry.map(truth)
    cal = {}
    for cl, g in t.groupby('cluster'):
        b0 = g.r.median(); s0 = max(1.4826 * (g.r - b0).abs().median(), 0.01) if len(g) >= 3 else PRIOR_SIGMA
        n0 = len(g)
        cal[(cl, None)] = (b0, s0, n0)
        for grp, h in g.groupby('group'):
            n = len(h)
            b = (n * h.r.median() + K_BIAS * b0) / (n + K_BIAS)
            sd = 1.4826 * (h.r - b).abs().median() if n >= 2 else s0
            s = max((n * sd + K_SIG * s0) / (n + K_SIG), 0.01)
            cal[(cl, grp)] = (b, s, n)
    return cal

def lookup(cal, cl, grp):
    if (cl, grp) in cal: return cal[(cl, grp)]
    if (cl, None) in cal:
        b, s, n = cal[(cl, None)]; return b, s * 1.25, 0
    return 0.0, PRIOR_SIGMA, 0

def wmedian(x, w):
    o = np.argsort(x); x, w = x[o], w[o]; c = np.cumsum(w) / w.sum()
    return float(x[np.searchsorted(c, 0.5)])

def predict(cv_item, cal):
    rows = []
    for r in cv_item.itertuples():
        b, s, n = lookup(cal, r.cluster, r.group)
        rows.append((r.cluster, r.y - b, s, r.tier))
    if not rows: return None
    cl = np.array([r[0] for r in rows]); z = np.array([r[1] for r in rows]); s = np.array([r[2] for r in rows]); tr = np.array([r[3] for r in rows])
    keep = np.ones(len(z), bool)
    for _ in range(3):
        w = 1 / s[keep] ** 2; mu = (w * z[keep]).sum() / w.sum()
        dev = np.abs(z - mu) / s
        if keep.sum() > 2 and dev[keep].max() > 3:
            keep[np.where(keep)[0][np.argmax(np.where(keep, dev, -1))]] = False
        else: break
    w = 1 / s[keep] ** 2; mu = (w * z[keep]).sum() / w.sum(); se = 1 / np.sqrt(w.sum())
    chi2 = float((w * (z[keep] - mu) ** 2).sum() / max(keep.sum() - 1, 1))
    se_eff = se * max(1.0, np.sqrt(chi2))
    return dict(mu=mu, se=se, se_eff=se_eff, chi2=chi2, wmed=wmedian(z[keep], w), n_clusters=int(keep.sum()),
                n_tier1=int((tr[keep] == 1).sum()), dropped=list(cl[~keep]), clusters=list(cl[keep]),
                z=dict(zip(cl, np.round(z, 4))), sig=dict(zip(cl, np.round(s, 4))))
