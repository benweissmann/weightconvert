"""Extract nutrition-label serving observations (household measure + grams) from
USDA Branded Foods and Open Food Facts. One row per product; label unit system."""
import csv, json, re, sys, os, gzip, hashlib
sys.path.insert(0, os.path.dirname(__file__))
from measure import parse_volume
csv.field_size_limit(10**9)
CATS = {'Flours & Corn Meal','Granulated, Brown & Powdered Sugar','Herbs & Spices','Baking Additives & Extracts',
 'Syrups & Molasses','Honey','Nut & Seed Butters','Vegetable & Cooking Oils','Butter & Spread','Cream','Milk','Cheese',
 'Yogurt','Baking Decorations & Dessert Toppings','Chocolate','Popcorn, Peanuts, Seeds & Related Snacks','Other Grains & Seeds',
 'Rice','Cereal','Jam, Jelly & Fruit Spreads','Canned Fruit','Pre-Packaged Fruit & Vegetables','Herbs/Spices/Extracts',
 'Grains/Flour','Baking/Cooking Mixes/Supplies','Gelatin, Gels, Pectins & Desserts','Milk Additives','Eggs & Egg Substitutes',
 'Plant Based Milk','Canned Vegetables','Processed Cereal Products','Seasoning Mixes, Salts, Marinades & Tenderizers',
 'Wholesome Snacks','Frozen Fruit & Fruit Juice Concentrates','Fruit & Vegetable Juice, Nectars & Fruit Drinks','Candy',
 'Cookies & Biscuits','Crackers & Biscotti','Tomatoes','Canned & Bottled Beans','Other Cooking Sauces','Salad Dressing & Mayonnaise',
 'Coffee','Frozen Vegetables','Pickles, Olives, Peppers & Relishes','Prepared Pasta & Pizza Sauces','Desserts/Dessert Sauces/Toppings'}
FR = re.compile(r'^\s*([\d\s/\.½¼¾⅓⅔⅛]+)\s*(cups?|cup|c\.|tbsps?|tablespoons?|tbs|tbsp\.|tsps?|teaspoons?|tsp\.)\b', re.I)

def parse_serving(text):
    if not text: return None
    t = text.strip().lower().replace('tbs.', 'tbsp').replace('tsp.', 'tsp')
    m = FR.match(t)
    if not m: return None
    v = parse_volume(m.group(0))
    if not v: return None
    q, u, _ = v
    if q <= 0 or q > 4: return None
    return q, u, t[m.end():].strip()

out_dir = '/home/user/raw/obs'
# --- USDA Branded ---
base = '/home/user/raw/usda/FoodData_Central_branded_food_csv_2025-12-18/FoodData_Central_branded_food_csv_2025-12-18'
sums = dict(l.split()[::-1] for l in open('/home/user/raw/usda/SHA256SUMS'))
desc = {}
with open(f'{base}/food.csv') as f:
    for r in csv.DictReader(f): desc[r['fdc_id']] = r['description']
n = 0; seen = set()
with open(f'{base}/branded_food.csv') as f, open(f'{out_dir}/label-usda-branded.jsonl', 'w') as out:
    for r in csv.DictReader(f):
        if r['branded_food_category'] not in CATS: continue
        if r['serving_size_unit'].lower() not in ('g', 'grm'): continue
        p = parse_serving(r['household_serving_fulltext'])
        if not p: continue
        try: g = float(r['serving_size'])
        except: continue
        if g <= 0: continue
        key = (r['gtin_upc'].lstrip('0'), g, r['household_serving_fulltext'].lower())
        if key in seen: continue
        seen.add(key)
        q, u, rest = p
        out.write(json.dumps(dict(source_id='label-usda-branded', source_name='USDA FDC Branded Foods (labels)', tier=2,
            url='https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_branded_food_csv_2025-12-18.zip',
            archive_path='/home/user/raw/usda/FoodData_Central_branded_food_csv_2025-12-18.zip',
            archive_sha256=sums['FoodData_Central_branded_food_csv_2025-12-18.zip'], fetched_at='2026-12-20T19:11:00Z',
            ingredient_raw=desc.get(r['fdc_id'], ''), measure_raw=r['household_serving_fulltext'], kind='volume', qty=q, unit=u,
            unit_system='label', size='', grams=g, grams_from_oz=False,
            snippet=f"fdc_id={r['fdc_id']} serving_size={r['serving_size']}{r['serving_size_unit']} household={r['household_serving_fulltext']}",
            origin_note=f"brand_owner={r['brand_owner']}; gtin={r['gtin_upc']}; category={r['branded_food_category']}",
            method='label', notes=rest, ingredients=r['ingredients'][:400], gtin=r['gtin_upc'].lstrip('0'),
            brand=r['brand_owner'] or r['brand_name'])) + '\n'); n += 1
print('branded', n)
# --- Open Food Facts ---
off = '/home/user/raw/off/en.openfoodfacts.org.products.csv.gz'
osha = open('/home/user/raw/off/SHA256SUMS').read().split()[0]
n = 0
with gzip.open(off, 'rt', errors='replace') as f, open(f'{out_dir}/label-off.jsonl', 'w') as out:
    rd = csv.reader(f, delimiter='\t'); hdr = next(rd); ix = {h: i for i, h in enumerate(hdr)}
    for row in rd:
        if len(row) != len(hdr): continue
        ss = row[ix['serving_size']]
        p = parse_serving(ss)
        if not p: continue
        try: g = float(row[ix['serving_quantity']])
        except: continue
        if g <= 0: continue
        m = re.search(r'\(\s*([\d.]+)\s*g\b', ss)  # require grams printed in the serving text
        if not m or abs(float(m.group(1)) - g) > 0.01: continue
        q, u, rest = p
        out.write(json.dumps(dict(source_id='label-off', source_name='Open Food Facts (labels)', tier=2,
            url='https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz',
            archive_path=off, archive_sha256=osha, fetched_at='2026-12-20T19:13:00Z',
            ingredient_raw=row[ix['product_name']], measure_raw=ss, kind='volume', qty=q, unit=u, unit_system='label', size='',
            grams=g, grams_from_oz=False, snippet=f"code={row[ix['code']]} serving_size={ss}",
            origin_note=f"brands={row[ix['brands']]}; countries={row[ix['countries_en']]}", method='label', notes=rest,
            ingredients=row[ix['ingredients_text']][:400], gtin=row[ix['code']].lstrip('0'), brand=row[ix['brands']],
            categories=row[ix['categories_en']][:200])) + '\n'); n += 1
print('off', n)
