"""Prepare blind labelling inputs: shuffle generated utterances, give them opaque ids,
and copy the instructions and reference files to a directory with no labels in it.
Usage: python3 scripts/nl/make-blind.py <gen_dir> <blind_dir> <k1,k2,...>"""
import json, random, sys, shutil, os
gen_dir, blind_dir, keys = sys.argv[1], sys.argv[2], sys.argv[3].split(',')
os.makedirs(blind_dir, exist_ok=True)
map_path = os.path.join(gen_dir, 'blind-map.json')
mapping = json.load(open(map_path)) if os.path.exists(map_path) else {}
for k in keys:
    rows = [json.loads(l) for l in open(os.path.join(gen_dir, f'gen-{k}.jsonl')) if l.strip()]
    random.Random(int(k) + 1000).shuffle(rows)
    with open(os.path.join(blind_dir, f'in-{k}.jsonl'), 'w') as f:
        for i, r in enumerate(rows):
            bid = f'b{k}-{i}'
            mapping[bid] = [r['id'], r['variant']]
            f.write(json.dumps({'id': bid, 'variant': '-', 'input': r['input']}) + '\n')
json.dump(mapping, open(map_path, 'w'))
for name in ('ingredients.json', 'aliases.json'):
    shutil.copy(os.path.join('data', name), blind_dir)
lab = open('scripts/nl/prompts/label.md').read()
lab = lab.replace('`data/ingredients.json`', f'`{blind_dir}/ingredients.json`').replace('`data/aliases.json`', f'`{blind_dir}/aliases.json`')
open(os.path.join(blind_dir, 'label.md'), 'w').write(lab)
print('prepared', keys)
