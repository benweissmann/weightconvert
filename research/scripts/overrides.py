"""King Arthur override candidates per the plan's rule. Biases for each item are learned with that item removed."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
import estimator as est
from common import entries, ka_table, load_evidence
E = entries(); ka = ka_table()
ev = load_evidence(); cv = est.cluster_values(ev)
items = [i for i, e in E.items() if e.get('ka') and e.get('kind', 'volume') == 'volume' and ka.get(e['ka'], {}).get('gPerMl') and i in set(cv.entry)]
truth = pd.Series({i: np.log(ka[E[i]['ka']]['gPerMl']) for i in items})
rows = []
for i in items:
    cal = est.fit(cv, truth.drop(i))
    c = cv[(cv.entry == i)]
    t1 = c[c.tier == 1]
    p = est.predict(t1, cal)
    if not p: continue
    k = truth[i]; g = ka[E[i]['ka']]['grams']; rnd = np.log1p(0.5 / g)
    half = 2.576 * p['se_eff'] + rnd
    gap = p['mu'] - k
    raw = dict(zip(t1.cluster, t1.y))
    # A tier 1 origin sides with KA if either its raw or its bias-corrected value is within 5% of KA.
    sides_ka = sorted({cl for cl, z in p['z'].items() if abs(z - k) <= np.log(1.05)} | {cl for cl, y in raw.items() if abs(y - k) <= np.log(1.05)})
    allp = est.predict(c, cal)
    rows.append(dict(entry=i, ka_name=E[i]['ka'], ka_volume=ka[E[i]['ka']]['volume'], ka_grams=g, ka_gpml=round(np.exp(k), 4),
        consensus_gpml=round(float(np.exp(p['mu'])), 4), gap_pct=round(float(np.expm1(gap) * 100), 1),
        lo99=round(float(np.exp(p['mu'] - half)), 4), hi99=round(float(np.exp(p['mu'] + half)), 4),
        n_tier1=p['n_clusters'], has_usda='usda' in p['clusters'], tier1_sides_with_ka=sides_ka,
        clusters={cl: round(float(np.exp(z)), 3) for cl, z in p['z'].items()},
        raw_clusters={cl: round(float(np.exp(y)), 3) for cl, y in raw.items()},
        label=(round(float(np.exp(allp['z']['label'])), 3) if allp and 'label' in allp['z'] else None),
        note=E[i].get('note', '')))
r = pd.DataFrame(rows)
r['passes'] = (r.n_tier1 >= 3) & r.has_usda & (abs(r.gap_pct) >= 5) & ((r.ka_gpml < r.lo99) | (r.ka_gpml > r.hi99)) & (r.tier1_sides_with_ka.str.len() == 0)
r['near'] = ~r.passes & (r.n_tier1 >= 2) & r.has_usda & (abs(r.gap_pct) >= 10) & (r.tier1_sides_with_ka.str.len() == 0)
r.to_json('/home/user/research/reports/override_candidates.json', orient='records', indent=1)
pd.set_option('display.width', 250); pd.set_option('display.max_colwidth', 80)
print(r[r.passes][['entry', 'ka_volume', 'ka_grams', 'ka_gpml', 'consensus_gpml', 'gap_pct', 'lo99', 'hi99', 'clusters', 'label']].to_string())
print('near:'); print(r[r.near][['entry', 'ka_gpml', 'consensus_gpml', 'gap_pct', 'n_tier1', 'clusters']].to_string())
