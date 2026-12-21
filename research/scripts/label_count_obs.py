"""US nutrition-label servings stated per item (e.g. "1 large egg (50 g)", "1 medium banana (126g)", "1 envelope (7g)").
Sources: USDA Branded Foods (US market) and Open Food Facts products sold in the United States."""
import csv, gzip, json, re, sys, os
csv.field_size_limit(10**9)
OUT = os.environ.get('WC_RAW', '/home/user/raw') + '/obs/label-count-us.jsonl'
VOL = re.compile(r'\b(cup|cups|tbsp|tablespoons?|tsp|teaspoons?|fl\.? ?oz|ml|oz|ounces?|grams?|g)\b', re.I)
ONE = re.compile(r'^\s*(1|one)\s+(?!/)([a-z][a-z \-\.]*)', re.I)
def parse(text):
    if not text: return None
    t = text.strip()
    m = ONE.match(t)
    if not m: return None
    words = re.split(r'[\(\[,]', m.group(2))[0].strip().lower()
    if not words or VOL.search(words): return None
    return words
base = '/home/user/raw/usda/FoodData_Central_branded_food_csv_2025-12-18/FoodData_Central_branded_food_csv_2025-12-18'
desc = {r['fdc_id']: r['description'] for r in csv.DictReader(open(f'{base}/food.csv'))}
n = 0
with open(OUT, 'w') as out:
    for r in csv.DictReader(open(f'{base}/branded_food.csv')):
        if r['market_country'] and r['market_country'] != 'United States': continue
        if r['serving_size_unit'].lower() not in ('g', 'grm'): continue
        w = parse(r['household_serving_fulltext'])
        if not w: continue
        try: g = float(r['serving_size'])
        except: continue
        if not 0 < g < 2000: continue
        out.write(json.dumps(dict(source_id='label-count-us', source_name='US nutrition labels (USDA Branded, Open Food Facts US)', tier=2,
            url='https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_branded_food_csv_2025-12-18.zip', ingredient_raw=desc.get(r['fdc_id'], ''),
            measure_raw=r['household_serving_fulltext'], kind='count', qty=None, unit='each', unit_system='label', size=w, grams=g,
            snippet=f"fdc_id={r['fdc_id']} serving_size={r['serving_size']}g household={r['household_serving_fulltext']}",
            gtin=r['gtin_upc'].lstrip('0'), brand=r['brand_owner'], ingredients=r['ingredients'][:300], category=r['branded_food_category'])) + '\n'); n += 1
    print('branded', n)
    off = '/home/user/raw/off/en.openfoodfacts.org.products.csv.gz'
    with gzip.open(off, 'rt', errors='replace') as f:
        rd = csv.reader(f, delimiter='\t'); hdr = next(rd); ix = {h: i for i, h in enumerate(hdr)}
        for row in rd:
            if len(row) != len(hdr) or 'United States' not in row[ix['countries_en']]: continue
            ss = row[ix['serving_size']]; w = parse(ss)
            if not w: continue
            m = re.search(r'\(\s*([\d.]+)\s*g\b', ss)
            if not m: continue
            g = float(m.group(1))
            if not 0 < g < 2000: continue
            out.write(json.dumps(dict(source_id='label-count-us', source_name='US nutrition labels (USDA Branded, Open Food Facts US)', tier=2,
                url='https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz', ingredient_raw=row[ix['product_name']],
                measure_raw=ss, kind='count', qty=None, unit='each', unit_system='label', size=w, grams=g, snippet=f"code={row[ix['code']]} serving_size={ss}",
                gtin=row[ix['code']].lstrip('0'), brand=row[ix['brands']], ingredients=row[ix['ingredients_text']][:300], category=row[ix['categories_en']][:200])) + '\n'); n += 1
print('total', n)
