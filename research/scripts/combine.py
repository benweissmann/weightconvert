"""Combine all observation JSONL files into one table with g/mL for volume rows."""
import json, glob, os, sys
import pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from measure import to_ml
rows = []
for f in sorted(glob.glob('/home/user/raw/obs/*.jsonl')):
    for i, line in enumerate(open(f)):
        r = json.loads(line); r['obs_id'] = f"{os.path.basename(f)[:-6]}:{i}"
        rows.append(r)
df = pd.DataFrame(rows)
df['qty'] = pd.to_numeric(df['qty'], errors='coerce')
df['ml'] = [to_ml(q, u, s) if k == 'volume' and q == q else None for q, u, s, k in zip(df.qty, df.unit, df.unit_system, df.kind)]
df['ml'] = pd.to_numeric(df['ml'], errors='coerce')
df['grams'] = pd.to_numeric(df['grams'], errors='coerce')
df['gpml'] = df.grams / df.ml
keep = ['obs_id','source_id','tier','kind','ingredient_raw','measure_raw','qty','unit','unit_system','size','grams','ml','gpml','method','notes','origin_note','url','snippet']
for c in ['ingredients','gtin','brand','categories']:
    if c in df: keep.append(c)
df[keep].to_parquet('/home/user/raw/all_obs.parquet')
print(df.groupby(['source_id','kind']).size().unstack(fill_value=0).to_string())
print('volume rows without ml:', ((df.kind=='volume') & df.ml.isna()).sum())
print(df[(df.kind=='volume') & df.ml.isna()].groupby(['source_id','unit','unit_system']).size().head(30))
