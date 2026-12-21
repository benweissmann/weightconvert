"""Per-source rate of exactly reproducing King Arthur (within 0.5%) or USDA (within 1%) values; writes reports/source_copying.md."""
import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
from common import entries, ka_table
E = entries(); ka = ka_table()
m = pd.read_parquet('/home/user/raw/matched.parquet'); m = m[m.kind == 'volume']
m['ka_g'] = m.entry.map(lambda i: (ka.get(E[i].get('ka') or '', {}) or {}).get('gPerMl'))
v = m[m.ka_g.notna()].copy(); v['d'] = np.log(v.gpml / v.ka_g.astype(float))
r = v.groupby('source_id').agg(rows=('d', 'size'), ka_exact=('d', lambda s: (s.abs() < 0.005).mean()), median_vs_ka=('d', 'median'))
r = r.join(m.groupby('source_id').copies_usda.mean().rename('usda_copy'))
open(os.path.join(os.path.dirname(__file__), '../reports/source_copying.md'), 'w').write(
    '# Source copying\n\nShare of each source\'s volume values that reproduce King Arthur (within 0.5%) or USDA (within 1%) for the same ingredient. '
    'Sources at 50% or more KA-exact (with 3+ overlaps) are treated as KA copies.\n\n' + r.sort_values('rows', ascending=False).round(3).to_markdown() + '\n')
print(r.sort_values('ka_exact', ascending=False).head(8).round(2))
