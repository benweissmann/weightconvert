import sys, os, json, hashlib
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(__file__))
from catalog import load_entries

GROUP = {}
for g, cats in {
    'flour': ['flour', 'starch'], 'grain': ['grain', 'cereal'],
    'fine': ['spice', 'herb', 'leavener', 'salt', 'coffee', 'cocoa'], 'sugar': ['sugar', 'sweetener'],
    'dense': ['syrup', 'juice', 'liquid', 'extract', 'oil', 'dairy', 'egg', 'fat', 'spread', 'nutbutter', 'fruit-canned'],
    'chunky': ['nut', 'seed', 'coconut', 'chocolate', 'candy', 'fruit-dried', 'cheese'],
    'produce': ['fruit-fresh', 'vegetable', 'other']}.items():
    for c in cats: GROUP[c] = g

# Sources whose values reproduce King Arthur's chart on >=50% of overlapping items (measured by
# research/scripts/source_copying.py; see research/reports/source_copying.md). They are treated as King Arthur copies and never used as evidence.
KA_COPY_SOURCES = {'instacart', 'gowintools', 'landolakes', 'taste-za', 'quaker'}
KA_JSON = '/home/user/weightconvert/data/ingredients.json'

def entries():
    E = load_entries()
    return {e['id']: e for e in E}

def ka_table():
    """King Arthur's own values: rows with origin king-arthur, or the original value kept on an override row."""
    ka = {}
    for r in json.load(open(KA_JSON)):
        o = r.get('origin', 'king-arthur')
        if o == 'king-arthur': ka[r['name']] = r
        elif o == 'override': ka[r['name']] = dict(r, grams=r['kaGrams'], gPerMl=r['kaGPerMl'])
    return ka

def load_evidence(volume=True):
    m = pd.read_parquet('/home/user/raw/matched.parquet')
    m = m[m.tier.isin([1, 2]) & ~m.source_id.isin(KA_COPY_SOURCES)]
    m = m[m.kind == ('volume' if volume else 'count')].copy()
    E = entries()
    m['group'] = m.entry.map(lambda i: GROUP.get(E[i]['category'], 'produce'))
    if volume:
        m['y'] = np.log(m.gpml)
    return m
