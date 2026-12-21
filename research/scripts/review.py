"""Show what each catalog entry matches. Usage: python3 review.py catalog/<file>.py [entry_id ...]
King Arthur values are deliberately NOT shown (held out)."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import pandas as pd
from catalog import load_entries, match
df = pd.read_parquet('/home/user/raw/all_obs.parquet')
df = df[~df.source_id.str.startswith('king')]
entries = load_entries([sys.argv[1]])
only = set(sys.argv[2:])
for e in entries:
    if only and e['id'] not in only: continue
    d = match(e, df)
    print(f"\n=== {e['id']} ({e.get('kind','volume')}, ka={'yes' if e.get('ka') else 'no'})  rows={len(d)}")
    if d.empty: continue
    val = 'gpml' if e.get('kind', 'volume') == 'volume' else 'grams'
    for sid, g in d.groupby('source_id'):
        print(f"  {sid:20s} n={len(g):3d} median {val}={g[val].median():.3f} range={g[val].min():.3f}-{g[val].max():.3f}")
    for (raw, meas), g in list(d.groupby(['ingredient_raw', 'measure_raw']))[:25]:
        print(f"     - [{g.source_id.iloc[0]}] {raw[:80]} | {meas[:40]} -> {g[val].iloc[0]:.3f}")
    n = d.groupby(['ingredient_raw', 'measure_raw']).ngroups
    if n > 25: print(f"     ... {n-25} more")
