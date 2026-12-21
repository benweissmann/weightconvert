"""Seal the locked King Arthur test set (20%, stratified by group) and assign 5 dev folds. Run once."""
import os, json, hashlib, sys
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
from common import entries, ka_table, GROUP, load_evidence
OUT = '/home/user/research/split.json'
if os.path.exists(OUT): raise SystemExit('split already sealed')
E = entries(); ka = ka_table(); ev = load_evidence()
have = set(ev.entry)
items = sorted(e['id'] for e in E.values() if e.get('ka') and e.get('kind', 'volume') == 'volume'
               and ka.get(e['ka'], {}).get('gPerMl') and e['id'] in have)
rng = np.random.default_rng(20261220)
test, folds = [], {}
by = {}
for i in items: by.setdefault(GROUP[E[i]['category']], []).append(i)
for g, ids in sorted(by.items()):
    ids = list(rng.permutation(ids)); k = round(0.2 * len(ids))
    test += ids[:k]
    for j, i in enumerate(ids[k:]): folds[i] = j % 5
blob = json.dumps(dict(test=sorted(test), folds=folds), sort_keys=True, indent=1)
open(OUT, 'w').write(blob)
print(len(items), 'KA items with evidence;', len(test), 'locked test;', len(folds), 'dev; sha256', hashlib.sha256(blob.encode()).hexdigest())
