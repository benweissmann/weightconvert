"""5-fold cross-fitting on the dev set: out-of-fold predictions of King Arthur values from other sources."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
from common import entries, ka_table, load_evidence
from estimator import cluster_values, fit, predict
E = entries(); ka = ka_table()
split = json.load(open('/home/user/research/split.json'))
ev = load_evidence(); cv = cluster_values(ev)
truth = pd.Series({i: np.log(ka[E[i]['ka']]['gPerMl']) for i in split['folds']})
grams = pd.Series({i: ka[E[i]['ka']]['grams'] for i in split['folds']})
out = []
for f in range(5):
    tr = truth[[i for i, k in split['folds'].items() if k != f]]
    cal = fit(cv, tr)
    for i, k in split['folds'].items():
        if k != f: continue
        p = predict(cv[cv.entry == i], cal)
        if p is None: continue
        p.update(entry=i, fold=f, truth=truth[i], ka_grams=grams[i], group=cv[cv.entry == i].group.iloc[0])
        out.append(p)
o = pd.DataFrame(out)
o['err'] = o.mu - o.truth
o['err_med'] = o.wmed - o.truth
o['round'] = np.log1p(0.5 / o.ka_grams)   # King Arthur integer-gram rounding allowance
o['ok5'] = o.err.abs() <= np.log(1.05) + o['round']
o['ok3'] = o.err.abs() <= np.log(1.03) + o['round']
o.to_pickle('/home/user/raw/oof.pkl')
print('dev items predicted:', len(o))
print('all: within5', o.ok5.mean().round(3), 'within3', o.ok3.mean().round(3), 'median abs err', np.expm1(o.err.abs().median()).round(4))
print(o.groupby('n_clusters').agg(n=('ok5', 'size'), ok5=('ok5', 'mean'), ok3=('ok3', 'mean')).round(3).to_string())
