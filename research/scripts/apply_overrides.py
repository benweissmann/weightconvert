"""Apply King Arthur overrides that Fuzzy approved (2026-12-21). Keeps the KA value on the row and in the changelog."""
import json, sys, os
sys.path.insert(0, os.path.dirname(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# Sorghum flour was approved on 2026-12-21 but withdrawn after review: Bob's Red Mill's raw value (140 g/cup) agrees with KA.
RAW_MATCHED = os.environ.get('WC_RAW', '/home/user/raw') + '/matched.parquet'
APPROVED = {'milk-dry-whole': 'Dried whole milk (powdered)'}
cands = {r['entry']: r for r in json.load(open(f'{REPO}/research/reports/override_candidates.json'))}
p = f'{REPO}/data/ingredients.json'; ing = json.load(open(p))
log = []
for eid, name in APPROVED.items():
    c = cands[eid]; assert c['passes'] and c['ka_name'] == name
    row = next(r for r in ing if r['name'] == name)
    if row.get('origin') == 'override': continue
    g = round(c['consensus_gpml'] * row['volumeMl'])
    log.append(dict(name=name, volume=row['volume'], kaGrams=row['grams'], newGrams=g, kaGPerMl=row['gPerMl'], newGPerMl=c['consensus_gpml'],
                    evidence=c['raw_clusters'], evidence_corrected=c['clusters'], labels=c['label'], interval99=[c['lo99'], c['hi99']], approvedBy='Fuzzy', approvedOn='2026-12-21'))
    row.update(kaGrams=row['grams'], kaGPerMl=row['gPerMl'], grams=g, gPerMl=c['consensus_gpml'], origin='override', evidence=f'evidence/{eid}.json')
    import pandas as pd
    mm = pd.read_parquet(RAW_MATCHED)
    d = mm[(mm.entry == eid) & mm.tier.isin([1, 2])]
    obs = [dict(source=r.source_id, cluster=r.cluster, tier=int(r.tier), url=r.url, ingredient=r.ingredient_raw, measure=r.measure_raw,
                grams=float(r.grams), gPerMl=round(float(r.gpml), 4), snippet=(r.snippet or '')[:300]) for r in d[d.cluster != 'label'].itertuples()]
    lab = d[d.cluster == 'label']
    labels = dict(products=int(len(lab)), median_gPerMl=round(float(lab.gpml.median()), 4)) if len(lab) else None
    json.dump(dict(id=eid, name=name, override=log[-1], observations=obs, labels=labels, rule='plan override rule: >=3 tier-1 origins incl USDA, 99% interval excludes KA, gap >=5%'),
              open(f'{REPO}/data/evidence/{eid}.json', 'w'), indent=1)
json.dump(ing, open(p, 'w'), indent=2, ensure_ascii=False); open(p, 'a').write('\n')
cl = f'{REPO}/data/OVERRIDES.md'
lines = ['# King Arthur overrides', '', 'Rows where King Arthur\'s value was replaced by source consensus. The original value stays on the row as kaGrams / kaGPerMl.', '',
         '| Ingredient | Volume | King Arthur | New | Sources, raw g/mL | Approved |', '|---|---|---|---|---|---|']
for r in ing:
    if r.get('origin') == 'override':
        ev = json.load(open(f"{REPO}/data/{r['evidence']}"))['override']
        lines.append(f"| {r['name']} | {r['volume']} | {r['kaGrams']} g | {r['grams']} g | {', '.join(f'{k} {v}' for k, v in ev['evidence'].items())}; labels {ev['labels']} | {ev['approvedBy']} {ev['approvedOn']} |")
open(cl, 'w').write('\n'.join(lines) + '\n')
print(log)
