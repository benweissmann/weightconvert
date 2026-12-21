"""Count units from US sources only (Fuzzy, 2026-12-21): USDA (SR Legacy, FNDDS, Foundation, AMS egg standard),
US manufacturers, America's Test Kitchen, and US nutrition labels (USDA Branded + Open Food Facts US).
Non-US databases (CNF, AUSNUT) and UK/AU/ZA sites are excluded."""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np, pandas as pd
from common import entries, KA_COPY_SOURCES
RAW = os.environ.get('WC_RAW', '/home/user/raw')
US_SOURCES = {'usda-sr', 'usda-fndds', 'usda-foundation', 'usda-ams-eggs', 'fleischmanns', 'redstar', 'knox', 'cabot', 'hersheys',
              'sunmaid', 'eaglebrand', 'bakefromscratch', 'atk'}
# Label rules: entry -> (product-name regex, serving-word regex, ingredient-list regex or None, name exclusions)
FRUIT = lambda w: (rf'\b{w}', rf'^(1 )?(medium|med\.?)?\s*{w}?s?$|^medium$', rf'^\s*(organic )?{w}s?\.?\s*$', r'dried|juice|sauce|chip|bar|cup|slice')
LABEL_RULES = {
    'egg-whole-large': (r'\beggs?\b', r'^(large )?egg$|^large$', r'^\s*(organic )?(fresh )?(grade a )?(large )?(brown |white )?(whole )?eggs?\.?\s*$',
                        r'white|liquid|hard|boil|salad|sandwich|bite|substitute|scrambl|patt|omelet|deviled|pickled'),
    'banana-medium': FRUIT('banana'), 'apple-medium': FRUIT('apple'), 'pear-medium': FRUIT('pear'), 'orange-medium': FRUIT('orange'),
    'lemon': FRUIT('lemon'), 'lime': FRUIT('lime'), 'onion-medium': (r'\bonions?\b', r'^(medium |med\.? )?onion$|^medium$', r'^\s*(organic )?(yellow |sweet |white |red )?onions?\.?\s*$', r'ring|powder|dried|fried|soup'),
    'carrot-medium': FRUIT('carrot'), 'potato-medium': (r'potato', r'^(medium )?potato(e)?$|^medium$', r'^\s*(organic )?(russet )?potato(es)?\.?\s*$', r'sweet|chip|fry|fries|mash|salad'),
    'sweet-potato-medium': (r'sweet potato', r'^(medium )?(sweet )?potato$|^medium$', r'^\s*(organic )?sweet potato(es)?\.?\s*$', r'chip|fry|fries|mash|pie'),
    'gelatin-envelope': (r'gelatin', r'envelope|packet', r'^\s*gelatin\.?\s*$', r'dessert|mix|flavor'),
    'garlic-clove': (r'garlic', r'^clove', None, r'powder|salt|minced|bread|sauce|roasted|black'),
    'baking-chocolate-square': (r'baking|unsweetened', r'^square$', r'chocolate', r'chip|mix|cocoa'),
}
E = entries()
m = pd.read_parquet(f'{RAW}/matched.parquet')
m = m[(m.kind == 'count') & m.source_id.isin(US_SOURCES) & ~m.source_id.isin(KA_COPY_SOURCES)]
# ATK's three onion rows were classed tier 1 by the collector (ATK recipe-testing standard), the rest of ATK is tier 3
m = m[(m.tier.isin([1, 2])) | (m.source_id == 'atk') & m.ingredient_raw.str.contains('onion', case=False)]
m['origin'] = np.where(m.source_id.str.startswith('usda'), 'usda', m.source_id)
lab = pd.read_json(f'{RAW}/obs/label-count-us.jsonl', lines=True).drop_duplicates(['gtin', 'grams'])
lab['n'] = lab.ingredient_raw.fillna('').str.lower(); lab['i'] = lab.ingredients.fillna('').str.lower(); lab['s'] = lab['size'].fillna('').str.lower()
out = []
for i, e in E.items():
    if e.get('kind') != 'count' or e.get('ka'): continue
    if i.startswith('egg') and i.endswith('-nfs'): continue
    d = m[m.entry == i]
    vals = {o: float(g.groupby('source_id').grams.median().median()) for o, g in d.groupby('origin')}
    lab_info = None
    if i in LABEL_RULES:
        npat, spat, ipat, nnone = LABEL_RULES[i]
        x = lab[lab.n.str.contains(npat) & lab.s.str.contains(spat) & ~lab.n.str.contains(nnone)]
        if ipat: x = x[x.i.str.contains(ipat)]
        if len(x) >= 3:
            mode_share = float((x.grams == x.grams.mode().iloc[0]).mean())
            lab_info = dict(products=int(len(x)), median=float(x.grams.median()), mode_share=round(mode_share, 2),
                            examples=[dict(product=r.ingredient_raw, serving=r.measure_raw, grams=r.grams, snippet=r.snippet) for r in x.head(10).itertuples()])
            vals['us-labels'] = float(x.grams.median())
    if not vals: continue
    usda = vals.get('usda')
    others = {k: v for k, v in vals.items() if k != 'usda'}
    agree = {k: v for k, v in others.items() if usda and abs(np.log(v / usda)) <= np.log(1.10)}
    disagree = {k: v for k, v in others.items() if usda and k not in agree}
    out.append(dict(id=i, name=e['name'], size=(e.get('sizes') or [''])[0], usda=usda, values=vals, agree=agree, disagree=disagree,
                    labels=lab_info, note=e.get('note', ''),
                    strict=bool(usda and agree and not disagree), usda_only=bool(usda and not disagree)))
r = pd.DataFrame(out)
json.dump(out, open(os.path.join(os.path.dirname(__file__), '../reports/count_us.json'), 'w'), indent=1, default=str)
pd.set_option('display.width', 250); pd.set_option('display.max_colwidth', 90)
print('entries with any US data', len(r), '| strict (USDA + another US origin within 10%)', r.strict.sum(), '| USDA, nothing disagrees', r.usda_only.sum())
print(r[['id', 'usda', 'values', 'strict', 'usda_only']].to_string())

# ---- Publish (rule: USDA-defined size; no US manufacturer or test-kitchen value more than 10% away) ----
# Per-item servings on labels of fresh produce are FDA reference amounts (e.g. 148 g for any "1 medium" potato or onion),
# which the plan classes as regulatory, not measured; they are shown in evidence but never decide acceptance for produce.
PRODUCE_LABELS_REGULATORY = {'banana-medium', 'apple-medium', 'pear-medium', 'orange-medium', 'lemon', 'lime', 'onion-medium',
                             'carrot-medium', 'potato-medium', 'sweet-potato-medium', 'garlic-clove'}
REPO = '/home/user/weightconvert'
pub, old = [], json.load(open(f'{REPO}/data/count-units.json'))
for o in out:
    i = o['id']
    if i.endswith('-nfs') or i.startswith('egg-inshell') or not o['usda']: continue
    dis = {k: v for k, v in o['disagree'].items() if not (k == 'us-labels' and i in PRODUCE_LABELS_REGULATORY)}
    o['accepted'] = not dis
    o['decisive_disagreement'] = dis
    if not o['accepted']: continue
    xs = [v for k, v in o['values'].items() if not (k == 'us-labels' and i in PRODUCE_LABELS_REGULATORY)]
    g = round(float(np.median(xs)), 1)
    pub.append(dict(id=i, name=o['name'], size=o['size'] or None, gramsEach=g, origin='usda' if len(xs) == 1 else 'consensus',
                    evidence=f'evidence/{i}.json', sources=len(xs), note=o['note']))
    d = m[m.entry == i]
    obs = [dict(source=r.source_id, tier=int(r.tier), url=r.url, ingredient=r.ingredient_raw, measure=r.measure_raw, grams=float(r.grams),
                snippet=(r.snippet or '')[:300]) for r in d.itertuples()]
    json.dump(dict(id=i, name=o['name'], gramsEach=g, rule='US sources only; USDA-defined size; no US manufacturer or test-kitchen value >10% away',
                   values=o['values'], label_servings=o['labels'], labels_regulatory=i in PRODUCE_LABELS_REGULATORY, observations=obs, note=o['note']),
              open(f'{REPO}/data/evidence/{i}.json', 'w'), indent=1, ensure_ascii=False, default=str)
for x in old:
    if x['id'] not in {p['id'] for p in pub}:
        try: os.remove(f"{REPO}/data/evidence/{x['id']}.json")
        except FileNotFoundError: pass
json.dump(pub, open(f'{REPO}/data/count-units.json', 'w'), indent=2, ensure_ascii=False)
json.dump(out, open(os.path.join(os.path.dirname(__file__), '../reports/count_us.json'), 'w'), indent=1, default=str)
print('published', len(pub)); print([ (p['id'], p['gramsEach']) for p in pub])
print('rejected:', [(o['id'], o['decisive_disagreement']) for o in out if o.get('accepted') is False])
