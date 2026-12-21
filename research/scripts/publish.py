"""Write accepted new ingredients into data/ingredients.json (+ provenance), data/evidence/<id>.json, and aliases."""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import numpy as np, pandas as pd
from common import entries, KA_COPY_SOURCES
from new_aliases import ALIASES
REPO = '/home/user/weightconvert'
REPOINT = {'tomato puree', 'passata', 'marinara', 'marinara sauce', 'blackstrap molasses', 'blackstrap', 'dutch process cocoa',
           'dutch-process cocoa', 'dutch cocoa', 'marmalade', 'sunflower oil', 'corn oil', 'grits', 'corn grits', 'instant nonfat dry milk'}
E = entries()
sel = json.load(open('/home/user/research/reports/selection.json'))
ing = json.load(open(f'{REPO}/data/ingredients.json'))
for r in ing:
    r.setdefault('origin', 'king-arthur')
names = {r['name'] for r in ing}
m = pd.read_parquet('/home/user/raw/matched.parquet')
m = m[m.tier.isin([1, 2]) & ~m.source_id.isin(KA_COPY_SOURCES)]
os.makedirs(f'{REPO}/data/evidence', exist_ok=True)
added = []
def evidence(i, kind, summary):
    d = m[(m.entry == i) & (m.kind == kind)]
    obs = []
    for r in d[~d.source_id.str.startswith('label')].itertuples():
        obs.append(dict(source=r.source_id, cluster=r.cluster, tier=int(r.tier), url=r.url, ingredient=r.ingredient_raw, measure=r.measure_raw,
                        grams=float(r.grams), gPerMl=(round(float(r.gpml), 4) if kind == 'volume' else None), snippet=(r.snippet or '')[:300]))
    lab = d[d.source_id.str.startswith('label')]
    labels = None
    if len(lab):
        labels = dict(products=int(len(lab)), median_gPerMl=round(float(lab.gpml.median()), 4),
                      iqr=[round(float(lab.gpml.quantile(.25)), 4), round(float(lab.gpml.quantile(.75)), 4)],
                      examples=[dict(source=r.source_id, product=r.ingredient_raw, serving=r.measure_raw, grams=float(r.grams), snippet=r.snippet)
                                for r in lab.head(20).itertuples()])
    json.dump(dict(id=i, **summary, observations=obs, labels=labels), open(f'{REPO}/data/evidence/{i}.json', 'w'), indent=1, ensure_ascii=False)
for v in sel['volume']:
    if not v['accepted']: continue
    name = v['name']; assert name not in names, name
    g = round(v['gpml'] * 236.588)
    ing.append(dict(name=name, volume='1 cup', volumeMl=236.588, grams=g, gPerMl=v['gpml'], origin='consensus', evidence=f"evidence/{v['id']}.json",
                    sources=v['n_clusters'], agreementPct=v['spread_pct'], scale=v['scale']))
    evidence(v['id'], 'volume', dict(name=name, gPerMl=v['gpml'], scale=v['scale'], cluster_values_raw=v['raw_clusters'], cluster_values_corrected=v['clusters'],
             correction='none (physical scale)' if v['scale'] == 'physical' else 'per-origin bias vs King Arthur, learned on King Arthur items in the same ingredient group',
             max_pairwise_spread_pct=v['spread_pct'], agreement_pct=v['band_pct'],
             rule='>=2 independent origins (>=1 tier 1), every pair within 10%; label data counts only when servings are >=5 g', note=v['note']))
    added.append((v['id'], name))
count_units = []
for c in sel['count']:
    if not c['accepted']: continue
    name = c['name']; assert name not in names, name
    e = E[c['id']]; size = (e.get('sizes') or [''])[0]
    count_units.append(dict(id=c['id'], name=name, size=size or None, gramsEach=c['grams'], origin='consensus', evidence=f"evidence/{c['id']}.json",
                    sources=c['n_clusters'], agreementPct=c['band_pct'], note=E[c['id']].get('note', '')))
    evidence(c['id'], 'count', dict(name=name, gramsEach=c['grams'], cluster_values=c['clusters'], agreement_pct=c['band_pct'],
             rule='>=2 independent origins, every pair within 10%', note=c['note']))
json.dump(count_units, open(f'{REPO}/data/count-units.json', 'w'), indent=2, ensure_ascii=False)
ing.sort(key=lambda r: r['name'].lower())
json.dump(ing, open(f'{REPO}/data/ingredients.json', 'w'), indent=2, ensure_ascii=False)
open(f'{REPO}/data/ingredients.json', 'a').write('\n')
al = json.load(open(f'{REPO}/data/aliases.json'))
n_new = n_re = 0
idname = dict(added)
for i, keys in ALIASES.items():
    if i not in idname: continue
    for k in keys:
        k = k.lower()
        if k not in al: al[k] = idname[i]; n_new += 1
        elif k in REPOINT: al[k] = idname[i]; n_re += 1
    lname = idname[i].lower()
    if lname not in al: al[lname] = idname[i]; n_new += 1
json.dump(al, open(f'{REPO}/data/aliases.json', 'w'), indent=2, ensure_ascii=False)
print('added', len(added), 'entries; aliases new', n_new, 'repointed', n_re)
