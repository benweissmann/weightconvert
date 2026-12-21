"""Load catalog entries and match observations to them.

A catalog file is a Python module defining ENTRIES, a list of dicts:
  id:        slug, unique across all files
  name:      display name for ingredients.json
  category:  one of flour, starch, grain, cereal, leavener, salt, sugar, syrup, sweetener,
             chocolate, cocoa, candy, extract, spice, herb, coffee, spread, dairy, cheese, egg,
             fat, oil, nut, seed, nutbutter, coconut, fruit-dried, fruit-fresh, fruit-canned,
             vegetable, juice, liquid, other
  kind:      'volume' or 'count'
  ka:        exact King Arthur name this entry corresponds to, or None for new entries
  all:       list of regexes that must ALL match the lowercased ingredient_raw
  any:       optional list of regexes, at least one must match ingredient_raw
  none:      optional list of regexes, none may match ingredient_raw
  m_any / m_none: optional regexes on lowercased measure_raw + ' ' + notes (e.g. packed, sifted, melted)
  sources:   optional list of source_ids to restrict to
  sizes:     for count entries, list of size words accepted (default all)
  note:      free text (form, packing, assumptions)
"""
import re, glob, importlib.util, os
import pandas as pd

def load_entries(paths=None):
    paths = paths or sorted(glob.glob('/home/user/research/catalog/*.py'))
    out = []
    for p in paths:
        spec = importlib.util.spec_from_file_location(os.path.basename(p)[:-3], p)
        m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
        for e in m.ENTRIES:
            e = dict(e); e['_file'] = os.path.basename(p); out.append(e)
    ids = [e['id'] for e in out]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup: raise SystemExit(f'duplicate ids: {dup}')
    return out

def _all(pats, s): return all(re.search(p, s) for p in pats)
def _any(pats, s): return any(re.search(p, s) for p in pats)

def match(entry, df):
    kind = entry.get('kind', 'volume')
    d = df[df.kind == kind]
    if entry.get('sources'): d = d[d.source_id.isin(entry['sources'])]
    names = d.ingredient_raw.str.lower().fillna('')
    meas = (d.measure_raw.fillna('') + ' ' + d.notes.fillna('')).str.lower()
    ok = []
    for n, m in zip(names, meas):
        good = _all(entry.get('all', []), n)
        if good and entry.get('any'): good = _any(entry['any'], n)
        if good and entry.get('none'): good = not _any(entry['none'], n)
        if good and entry.get('m_any'): good = _any(entry['m_any'], m)
        if good and entry.get('m_none'): good = not _any(entry['m_none'], m)
        ok.append(good)
    d = d[ok]
    if kind == 'count' and entry.get('sizes'):
        d = d[d['size'].fillna('').isin(entry['sizes'])]
    return d
