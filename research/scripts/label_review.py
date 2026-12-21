"""Apply LABEL_RULES (catalog_labels.py) to nutrition-label observations and print, per entry:
product count, median and IQR of gpml, and sample product names + ingredient snippets.

Usage: python3 scripts/label_review.py [--samples N] [--summary] [entry_id_or_regex ...]
  --summary   one line per entry (count, median, IQR), no samples
  --samples N number of sample products per entry (default 15)
Entry args are regexes matched against entry ids (full match first, then search).
King Arthur products are always dropped (brand or name contains "king arthur").
"""
import sys, os, re, argparse
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
sys.path.insert(0, HERE)
LABEL_SOURCES = ('label-usda-branded', 'label-off')


def load_labels(path='/home/user/raw/all_obs.parquet'):
    df = pd.read_parquet(path)
    df = df[df.source_id.isin(LABEL_SOURCES)].copy()
    for c in df.columns:
        if str(df[c].dtype) in ('string', 'str') or df[c].dtype == object:
            df[c] = df[c].astype(object)
    # object dtype so pandas uses Python `re` (same semantics as re.search; arrow/RE2 lacks lookarounds)
    df['lname'] = df.ingredient_raw.fillna('').str.lower()
    df['lingr'] = df.ingredients.fillna('').str.lower()
    df['lmeas'] = (df.measure_raw.fillna('') + ' ' + df.notes.fillna('')).str.lower()
    ka = df.brand.fillna('').str.lower().str.contains('king arthur') | df.lname.str.contains('king arthur')
    return df[~ka]


def _filter(d, col, pats, mode):
    """Keep rows of d where lowercased text column `col` satisfies the patterns.
    mode: all (every pattern), any (at least one), none (no pattern). Uses Python re.search semantics."""
    if not pats or d.empty:
        return d
    s = d[col]
    if mode == 'all':
        for p in pats:
            d = d[d[col].str.contains(p, regex=True)]
        return d
    big = '|'.join(f'(?:{p})' for p in pats)
    m = s.str.contains(big, regex=True)
    return d[~m] if mode == 'none' else d[m]


def apply_rule(rule, df):
    d = _filter(df, 'lname', rule.get('name_all'), 'all')
    d = _filter(d, 'lname', rule.get('name_any'), 'any')
    d = _filter(d, 'lname', rule.get('name_none'), 'none')
    d = _filter(d, 'lingr', rule.get('ingr'), 'any')
    d = _filter(d, 'lingr', rule.get('ingr_none'), 'none')
    d = _filter(d, 'lmeas', rule.get('m_any'), 'any')
    d = _filter(d, 'lmeas', rule.get('m_none'), 'none')
    return d


def n_products(d):
    """distinct products: by gtin when present, else by (name, brand)."""
    key = d.gtin.fillna('').where(d.gtin.fillna('') != '', d.lname + '|' + d.brand.fillna('').str.lower())
    return key.nunique()


def main():
    import warnings; warnings.filterwarnings('ignore', category=UserWarning)
    ap = argparse.ArgumentParser()
    ap.add_argument('--samples', type=int, default=15)
    ap.add_argument('--summary', action='store_true')
    ap.add_argument('ids', nargs='*')
    a = ap.parse_args()
    from catalog_labels import LABEL_RULES
    df = load_labels()
    ids = list(LABEL_RULES)
    if a.ids:
        ids = [i for i in ids if any(re.fullmatch(p, i) for p in a.ids)] or \
              [i for i in ids if any(re.search(p, i) for p in a.ids)]
    rows = []
    for eid in ids:
        d = apply_rule(LABEL_RULES[eid], df)
        n = n_products(d)
        g = d.gpml
        q1, med, q3 = (g.quantile(.25), g.median(), g.quantile(.75)) if len(d) else (float('nan'),) * 3
        rows.append((eid, n, len(d), med, q1, q3))
        if a.summary:
            print(f'{eid:34s} products={n:4d} rows={len(d):4d} median={med:.3f} IQR={q1:.3f}-{q3:.3f}' + ('   <5' if n < 5 else ''))
            continue
        print(f'\n=== {eid}  products={n} rows={len(d)}  median gpml={med:.3f}  IQR={q1:.3f}-{q3:.3f}')
        if d.empty: continue
        for src, s in d.groupby('source_id'):
            print(f'   {src:20s} n={len(s):4d} median={s.gpml.median():.3f}')
        samp = d.drop_duplicates('lname').sample(min(a.samples, d.lname.nunique()), random_state=0) if len(d) else d
        for _, r in samp.iterrows():
            print(f'   - {r.ingredient_raw[:60]:60s} | {str(r.measure_raw)[:22]:22s} {r.gpml:.3f} | {r.lingr[:70]}')
    if a.summary:
        few = [r[0] for r in rows if r[1] < 5]
        print(f'\n{len(rows)} entries, {len(rows) - len(few)} with >=5 products; <5: {few}')


if __name__ == '__main__':
    main()
