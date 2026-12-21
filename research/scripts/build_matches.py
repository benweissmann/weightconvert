"""Match every observation to catalog entries; assign origin clusters; write matched.parquet."""
import sys, os, json, math
sys.path.insert(0, os.path.dirname(__file__)); sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
import numpy as np, pandas as pd
from catalog import load_entries, match
from label_review import load_labels, apply_rule
from catalog_labels import LABEL_RULES

df = pd.read_parquet('/home/user/raw/all_obs.parquet')
df = df[~df.source_id.str.startswith('label')]
labels = load_labels()
E = load_entries()
parts = []
for e in E:
    d = match(e, df)
    if e['id'] in LABEL_RULES and e.get('kind', 'volume') == 'volume':
        l = apply_rule(LABEL_RULES[e['id']], labels)
        # one row per product (gtin), USDA branded and OFF are the same label universe
        l = l.assign(_k=l.gtin.fillna('') + '|' + l.grams.round(1).astype(str))
        l = l.drop_duplicates('_k').drop(columns=['_k', 'lname', 'lingr', 'lmeas'])
        d = pd.concat([d, l], ignore_index=True)
    if d.empty: continue
    d = d.assign(entry=e['id'])
    parts.append(d)
m = pd.concat(parts, ignore_index=True)
m = m[(m.kind == 'count') | (m.gpml > 0.02) & (m.gpml < 3)]
m['source_id'] = m.source_id.astype(str)

# ---- origin clusters ----
m['cluster'] = m.source_id
m.loc[m.source_id.str.startswith('usda-') & (m.source_id != 'usda-ams-eggs'), 'cluster'] = 'usda'
m.loc[m.source_id.str.startswith('label-'), 'cluster'] = 'label'
# Manufacturer nutrition-label servings (tier 2) are the same kind of evidence as label data: one cluster.
m.loc[(m.tier == 2), 'cluster'] = 'label'
fao_usda = (m.source_id == 'fao-density') & m.origin_note.fillna('').str.contains('USDA|FNDDS', case=False)
m.loc[fao_usda, 'cluster'] = 'usda'
# value-identity copy detection vs USDA: a non-USDA value within 1% of a USDA value for the same entry
val = np.where(m.kind == 'volume', m.gpml, m.grams)
m['val'] = val
usda_vals = m[m.cluster == 'usda'].groupby('entry').val.apply(lambda s: np.array(sorted(set(s.round(6)))))
def near_usda(row):
    a = usda_vals.get(row.entry)
    if a is None or row.cluster in ('usda', 'label'): return False
    return bool(np.any(np.abs(np.log(a / row.val)) < 0.01))
m['copies_usda'] = [near_usda(r) for r in m.itertuples()]
gov = m.source_id.isin(['cnf', 'ausnut', 'fao-density'])
m.loc[m.copies_usda & gov, 'cluster'] = 'usda'
# If most of a government source's rows for an entry reproduce USDA, the rest are variants of the same copied record.
share = m[gov].groupby(['entry', 'source_id']).copies_usda.transform('mean')
m.loc[share[share >= 0.5].index, 'cluster'] = 'usda'
# Within one source and entry, drop rows more than 15% from that source's own median (typos). Rows just under the
# threshold, e.g. CNF 30 ml sunflower oil = 1.048 g/mL (13.8% off), stay but cannot move a cluster median.
med = m.groupby(['entry', 'source_id']).val.transform('median')
cnt = m.groupby(['entry', 'source_id']).val.transform('size')
bad = (m.cluster != 'label') & (cnt >= 3) & (np.abs(np.log(m.val / med)) > np.log(1.15))
print('within-source outlier rows dropped:', int(bad.sum()))
m = m[~bad]
tier = m.groupby('source_id').tier.first()
m['tier'] = m.source_id.map(tier).astype(int)
m.to_parquet('/home/user/raw/matched.parquet')
print(len(m), 'matched rows over', m.entry.nunique(), 'entries')
print(m.groupby(['cluster']).agg(rows=('entry', 'size'), entries=('entry', 'nunique')).sort_values('rows', ascending=False).head(40).to_string())
print('copies_usda by source:', m[m.copies_usda].groupby('source_id').size().to_dict())
