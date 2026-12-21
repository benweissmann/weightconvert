"""Select new ingredients that independent sources verify to within ±10%, and count units.
Volume rule: >=2 independent origin clusters (>=1 tier 1), no cluster rejected as an outlier,
every cluster within ±10% of the consensus. Calibration uses all King Arthur items.
Liquids/dense items ('dense' group) are reported on the physical scale (no King Arthur bias)."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
import estimator as est
from common import entries, ka_table, load_evidence, GROUP
E = entries(); ka = ka_table()
ev = load_evidence(); cv = est.cluster_values(ev)
items = [i for i, e in E.items() if e.get('ka') and ka.get(e['ka'], {}).get('gPerMl') and i in set(cv.entry)]
cal = est.fit(cv, pd.Series({i: np.log(ka[E[i]['ka']]['gPerMl']) for i in items}))
BAND = np.log(1.10)
# Physical plausibility bounds (g/mL) for liquids reported on the physical scale.
BOUNDS = {'oil': (0.88, 0.96)}
BOUNDS_ID = {i: (0.98, 1.10) for i in ['kefir', 'half-and-half', 'cream-light', 'egg-whole-liquid', 'egg-white-liquid', 'egg-yolk-liquid', 'egg-substitute']}
mm = pd.read_parquet('/home/user/raw/matched.parquet')
label_g = mm[mm.cluster == 'label'].groupby('entry').grams.median()
out = []
for i, e in E.items():
    if e.get('ka') or e.get('kind', 'volume') != 'volume': continue
    c = cv[cv.entry == i]
    lo, hi = BOUNDS_ID.get(i) or BOUNDS.get(e['category'], (0, 99))
    c = c[(np.exp(c.y) >= lo) & (np.exp(c.y) <= hi)]
    # Label servings rounded to whole grams on servings under 5 g (e.g. "1 tsp (4 g)") are quantized coarser than ±10%:
    # they cannot count as an independent origin.
    if label_g.get(i, 99) < 5: c = c[c.cluster != 'label']
    if c.empty: continue
    grp = GROUP[e['category']]
    use = {k: ((0.0, v[1], v[2]) if grp == 'dense' else v) for k, v in cal.items()}
    p = est.predict(c, use)
    kept = [p['z'][cl] for cl in p['clusters']]
    band = max(abs(z - p['mu']) for z in kept)
    spread = max(kept) - min(kept)          # pairwise: every two origins within 10% of each other
    ok = p['n_clusters'] >= 2 and p['n_tier1'] >= 1 and spread <= BAND and (not p['dropped'] or p['n_clusters'] >= 3)
    raw = dict(zip(c.cluster, np.round(np.exp(c.y), 4)))
    out.append(dict(id=i, name=e['name'], category=e['category'], group=grp, accepted=bool(ok), gpml=round(float(np.exp(p['mu'])), 4),
                    band_pct=round(float(np.expm1(band) * 100), 1), n_clusters=p['n_clusters'], n_tier1=p['n_tier1'],
                    clusters={k: round(float(np.exp(v)), 4) for k, v in p['z'].items()}, raw_clusters={k: float(v) for k, v in raw.items()},
                    spread_pct=round(float(np.expm1(spread) * 100), 1), dropped=p['dropped'],
                    scale='physical' if grp == 'dense' else 'king-arthur', note=e.get('note', '')))
r = pd.DataFrame(out)
print('volume: accepted', r.accepted.sum(), 'of', len(r))
# ---- count units ----
m = pd.read_parquet('/home/user/raw/matched.parquet')
from common import KA_COPY_SOURCES
m = m[(m.kind == 'count') & m.tier.isin([1, 2]) & ~m.source_id.isin(KA_COPY_SOURCES)]
cu = []
for i, e in E.items():
    if e.get('kind') != 'count' or e.get('ka') or i.endswith('-nfs') and i.startswith('egg'): continue
    d = m[m.entry == i]
    if d.empty: continue
    s = d.groupby(['cluster', 'source_id']).grams.median().groupby('cluster').median()
    med = float(np.median(s.values)); band = float(np.max(np.abs(np.log(s.values / med))))
    ok = len(s) >= 2 and np.log(s.max() / s.min()) <= BAND
    cu.append(dict(id=i, name=e['name'], accepted=bool(ok), grams=round(med, 1), band_pct=round(float(np.expm1(band) * 100), 1),
                   n_clusters=len(s), clusters={k: round(float(v), 1) for k, v in s.items()}, ka=e.get('ka'), note=e.get('note', '')))
c = pd.DataFrame(cu)
print('count: accepted', c.accepted.sum(), 'of', len(c))
json.dump(dict(volume=out, count=cu), open('/home/user/research/reports/selection.json', 'w'), indent=1)
pd.set_option('display.width', 250); pd.set_option('display.max_colwidth', 70)
print(r[r.accepted][['id', 'gpml', 'band_pct', 'n_clusters', 'scale', 'clusters']].to_string())
print(c[c.accepted][['id', 'grams', 'band_pct', 'clusters']].to_string())
