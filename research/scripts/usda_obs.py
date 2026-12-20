"""Turn USDA FDC food_portion rows (SR Legacy, FNDDS, Foundation) into observations."""
import csv, json, sys, hashlib, os, datetime
sys.path.insert(0, os.path.dirname(__file__))
from measure import parse_volume, parse_size

RAW = '/home/user/raw/usda'
REL = {
    'usda-sr': ('FoodData_Central_sr_legacy_food_csv_2018-04', 'USDA FDC SR Legacy'),
    'usda-fndds': ('FoodData_Central_survey_food_csv_2024-10-31', 'USDA FDC FNDDS (Survey)'),
    'usda-foundation': ('FoodData_Central_foundation_food_csv_2025-12-18', 'USDA FDC Foundation'),
}
sums = dict(l.split()[::-1] for l in open(f'{RAW}/SHA256SUMS'))
for sid, (d, name) in REL.items():
    base = f'{RAW}/{d}/{d}'
    foods = {r['fdc_id']: r['description'] for r in csv.DictReader(open(f'{base}/food.csv'))}
    units = {r['id']: r['name'] for r in csv.DictReader(open(f'{base}/measure_unit.csv'))}
    out = open(f'/home/user/raw/obs/{sid}.jsonl', 'w'); n = 0
    raw_lines = open(f'{base}/food_portion.csv').read().splitlines()[1:]
    for r, line in zip(csv.DictReader(open(f'{base}/food_portion.csv')), raw_lines):
        if r['fdc_id'] not in foods: continue
        g = float(r['gram_weight'] or 0)
        if g <= 0: continue
        unit_name = units.get(r['measure_unit_id'], '')
        if sid == 'usda-fndds':
            text = r['portion_description']
        elif unit_name and unit_name != 'undetermined':
            text = f"{r['amount']} {unit_name} {r['portion_description']} {r['modifier']}".strip()
        else:
            text = f"{r['amount']} {r['modifier']} {r['portion_description']}".strip()
        text = ' '.join(text.split())
        v = parse_volume(text)
        rec = dict(source_id=sid, source_name=name, tier=1,
                   url=f'https://fdc.nal.usda.gov/fdc-datasets/{d}.zip',
                   archive_path=f'{RAW}/{d}.zip', archive_sha256=sums[f'{d}.zip'],
                   fetched_at='2026-12-20T19:11:00Z', ingredient_raw=foods[r['fdc_id']],
                   measure_raw=text, grams=g, grams_from_oz=False, snippet=line,
                   origin_note=f"fdc_id {r['fdc_id']}; data_points={r['data_points']}", method='not stated', notes='',
                   fdc_id=r['fdc_id'])
        if v:
            q, u, rest = v
            if rest.startswith('(') and 'fl oz' in rest and u == 'cup':
                pass
            rec.update(kind='volume', qty=q, unit=u, unit_system='us', size='', notes=rest)
        else:
            sz = parse_size(text)
            if not sz and not text.lower().startswith('1 '): continue
            if text.lower().split()[0] not in ('1', '1.0'): continue
            rec.update(kind='count', qty=None, unit='each', unit_system='us', size=sz or '', notes=text)
        out.write(json.dumps(rec) + '\n'); n += 1
    print(sid, n)
