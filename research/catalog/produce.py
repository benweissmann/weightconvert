"""Produce, juices, savory-bake vegetables, baking liquids (volume) + COUNT entries across categories.

Conventions
- USDA SR / CNF / AUSNUT count portions are edible portion (refuse removed: peel, core, pits, shell)
  unless the name says "with peel"/"unpeeled"; university-extension and test-kitchen rows
  are as-purchased (whole item, peel on).
- "1 lb = N medium" extension rows (grams for the whole group) are excluded from all count
  entries via GROUP_M; per-item ranges ("range low"/"range high") are kept.
- Extension "1 lb yields N cups sliced/mashed" rows weigh the WHOLE as-purchased fruit, so they
  are excluded from volume entries for produce with peel/core/pit refuse (YIELD_SRC); they are
  kept for berries, dried fruit and mushrooms (negligible refuse).
"""

# ---- shared filters -------------------------------------------------------------
DISH = (r'babyfood|baby |bread|\bpie\b|cake|muffin|salad|soup|casserole|cobbler|crisp\b|cereal|smoothie|'
        r'shake|pudding|cookie|snack|fast food|restaurant|yogurt|yoghurt|ice cream|sherbet|sorbet|'
        r'beverage(?!s?, (coffee|water))|nectar|cocktail|\bbar\b|danish|strudel|tart\b|turnover|gelatin|'
        r'leather|candies|confectionery|chocolate|topping|jam\b|jams|preserves|jelly|pie filling|'
        r'dessert|frozen novelties|fritter|dumpling|sandwich|pizza(?! sauce)|chips?\b|puffs|fries|'
        r'with cheese|stuffed|souffle|omelet|scrambled|chicken|beef|pork|turkey|fish|shrimp|sausage|'
        r'tofu|lamb|venison|\bham\b|dish|kabob|infant|formula|toddler')
NOFAT = r'fat added|with butter|with margarine|with oil|cooked with|ns as to fat|ns as to form'
ICE = [r'with ice', r'\bice\b']
YIELD_SRC = ['almanac', 'msstate-extension', 'nmsu-extension', 'landolakes', 'ucanr-extension',
             'umn-extension']
GROUP_M = [r'the group', r'not per item', r'grams (are|is) for \d', r'grams for \d', r'for the stated count',
           r'per dozen', r'dozen eggs', r'count \d', r'half onion', r'^\s*½']
PART_M = [r'slice', r'strip', r'wedge', r'\bring\b', r'piece', r'chunk', r'section', r'\bhalf\b', r'linear',
          r'extra small', r'baby', r'mini', r'nlea', r'serving', r'package', r'container', r'\boz\b',
          r'\bcup\b', r'tbsp', r'tablespoon', r'teaspoon', r'\blb\b', r'pound', r'\bstick\b(?!.*butter)',
          r'bag\b']


ALL_SRC = ['almanac', 'arrowheadmills', 'atk', 'ausnut', 'bakefromscratch', 'bakerbettie', 'bobsredmill', 'cabot',
           'calculatorsite', 'challenge', 'clabbergirl', 'cnf', 'crisco', 'csun-lisagor', 'eaglebrand',
           'everydaydelicious', 'fao-density', 'fleischmanns', 'ghirardelli', 'goodto', 'gowintools', 'hersheys',
           'illinois-extension', 'imperialsugar', 'instacart', 'jennymorris', 'joyofbaking', 'kerrygold', 'knox',
           'ksu-extension', 'landolakes', 'morton', 'msstate-extension', 'nigella', 'nmsu-extension', 'quaker',
           'redstar', 'reluctantgourmet', 'sallys', 'sunmaid', 'swansdown', 'taste-za', 'traditionaloven',
           'ucanr-extension', 'umn-extension', 'usda-ams-eggs', 'usda-fndds', 'usda-foundation', 'usda-sr',
           'usu-extension', 'womensweekly-au']


def _excl(e):
    ex = e.pop('sources_exclude', None)
    if ex:
        e['sources'] = [x for x in ALL_SRC if x not in ex]
    return e


def V(id, name, category, all_, ka=None, **kw):
    e = dict(id=id, name=name, category=category, kind='volume', ka=ka, all=all_)
    e.update(kw)
    return _excl(e)


def C(id, name, category, all_, sizes=None, ka=None, m_none=None, group_ok=False, **kw):
    """Count entry; group rows always excluded (unless group_ok, for per-item rows whose notes mention a dozen)."""
    e = dict(id=id, name=name, category=category, kind='count', ka=ka, all=all_,
             m_none=(m_none or []) + ([] if group_ok else GROUP_M))
    if sizes:
        e['sizes'] = sizes
    e.update(kw)
    return _excl(e)


def KA_ONLY(id, name, category, ka, note):
    return dict(id=id, name=name, category=category, kind='volume', ka=ka, all=[r'^$'], note=note)


ENTRIES = []
A = ENTRIES.append

# =================================================================================
# VOLUME: fresh / frozen fruit
# =================================================================================
A(V('apples-peeled-sliced', 'Apples (peeled, sliced)', 'fruit-fresh', [r'^apples?\b'],
    ka='Apples (peeled, sliced)',
    any=[r'without skin', r'peeled, raw'], none=[r'unpeeled', r'(?<!un)cooked', r'boiled', r'microwave', DISH],
    m_any=[r'slice'], note='Raw, peeled, sliced. USDA/CNF "without skin, slices"; AUSNUT peeled "density, sliced".'))
A(V('apples-chopped', 'Apples (chopped, unpeeled)', 'fruit-fresh', [r'^apples?\b'],
    any=[r'with skin', r'unpeeled', r'^apples?, raw(?!.*without)'], none=[r'without skin', r'\bpeeled', r'(?<!un)cooked', DISH],
    m_any=[r'quarter', r'chopped'], note='Raw apple with skin, quartered or chopped (USDA "quartered or chopped").'))
A(V('apples-grated', 'Apples (grated)', 'fruit-fresh', [r'^apple'], any=[r'shredded', r'grated'],
    none=[DISH], note='Raw grated/shredded apple, lightly filled cup.'))
A(V('apples-dried-diced', 'Apples (dried, diced)', 'fruit-dried', [r'^apples?, dried'], ka='Apples (dried, diced)',
    none=[r'stewed', r'(?<!un)cooked', DISH], m_none=[r'ring', r'slice'],
    note='Dried (not low-moisture) apple, cup measure; USDA/FNDDS/AUSNUT do not state the cut (USDA counts it in rings). '
         'Dried apple slices/coarse pieces measured loose are much bulkier (see apples-dried-slices).'))
A(V('apples-dried-slices', 'Apples (dried, slices or rings)', 'fruit-dried', [r'^apple slices|^dried apples, coarsely'],
    none=[DISH],
    note='Dried apple slices/rings, loose; FAO and Women\'s Weekly coarse chopped dried apple (0.24) are both very bulky.'))
A(V('applesauce', 'Applesauce', 'fruit-canned', [r'applesauce|apple sauce'], ka='Applesauce',
    none=[r'(?<!un)sweetened', r'flavored', r'regular', DISH, r' and '],
    note='Plain/unsweetened applesauce. Sweetened, flavored and FNDDS "regular" (sweetened by default) rows excluded.'))
A(V('apple-juice', 'Apple juice', 'juice', [r'^apple juice'], none=[r'concentrate', r'beverage', r'blend', r'light'],
    m_none=ICE, note='Ready-to-drink 100% apple juice.'))
A(V('apple-cider', 'Apple cider (sweet)', 'juice', [r'^apple cider$'], m_none=ICE,
    note='Non-alcoholic apple cider.'))
A(V('apple-juice-concentrate', 'Apple juice concentrate', 'juice', [r'^apple juice', r'concentrate'],
    ka='Apple juice concentrate', none=[r'(?<!un)diluted', r'(?<!not )reconstituted'], any=[r'undiluted'],
    note='Frozen concentrate, undiluted.'))

A(V('bananas-mashed', 'Bananas (mashed)', 'fruit-fresh', [r'banana'], ka='Bananas (mashed)',
    none=[r'pepper', r'dehydrated', r'powder', r'juice', DISH, r'frozen'], m_any=[r'mash'],
    sources_exclude=YIELD_SRC,
    note='Ripe banana, mashed. Extension "1 lb bananas = N cups mashed" rows excluded (weight includes peel).'))
A(V('bananas-sliced', 'Bananas (sliced)', 'fruit-fresh', [r'banana'],
    none=[r'pepper', r'dehydrated', r'powder', r'juice', DISH, r'frozen'], m_any=[r'slice'],
    note='Raw banana, sliced.'))

A(V('blueberries', 'Blueberries (fresh or frozen)', 'fruit-fresh', [r'blueberr|bluberr'], ka='Blueberries (fresh or frozen)',
    sources_exclude=['msstate-extension'],
    none=[r'dried', r'canned', r'(?<!un)sweetened', r'juice', r'syrup', r'wild', DISH],
    m_none=[r'(?<!un)thawed'],
    note='Whole raw or frozen-unthawed unsweetened (cultivated) blueberries.'))
A(V('blueberries-wild', 'Blueberries (wild, frozen)', 'fruit-fresh', [r'blueberr', r'wild'], none=[DISH, r'dried', r'canned'],
    note='Wild (lowbush) blueberries, smaller berries; separate from cultivated.'))
A(V('blueberries-dried', 'Blueberries (dried)', 'fruit-dried', [r'blueberr', r'dried'], ka='Blueberries (dried)',
    none=[DISH, r'powder'], note='Dried sweetened blueberries.'))
A(KA_ONLY('blueberry-powder', 'Dried Blueberry Powder', 'fruit-dried', 'Dried Blueberry Powder', 'KA product; no generic source.'))
A(V('blueberry-juice', 'Blueberry juice', 'juice', [r'^blueberry juice'], ka='Blueberry juice', m_none=ICE))
A(V('berries-mixed-frozen', 'Berries (frozen, mixed)', 'fruit-fresh', [r'berr'], ka='Berries (frozen)',
    any=[r'^berries, frozen', r'mixed berry, frozen', r'frozen mixed berries'], none=[DISH],
    note='Frozen mixed berries, unthawed.'))
A(V('blackberries', 'Blackberries (fresh)', 'fruit-fresh', [r'^blackberr'],
    none=[r'juice', r'canned', r'syrup', r'wild', DISH, r'frozen'],
    note='Whole raw blackberries.'))
A(V('raspberries', 'Raspberries (fresh)', 'fruit-fresh', [r'^raspberr'], ka='Raspberries (fresh)',
    none=[r'frozen', r'canned', r'syrup', r'wild', DISH, r'juice'], m_none=[r'pint as purchased'],
    note='Whole raw raspberries. USDA "1 pint as purchased" (yield basis) excluded.'))
A(V('raspberries-frozen', 'Raspberries (frozen)', 'fruit-fresh', [r'^raspberr', r'frozen'],
    none=[r'(?<!un)sweetened', DISH], m_none=[r'(?<!un)thawed'], note='Frozen unsweetened, unthawed.'))
A(V('strawberries-sliced', 'Strawberries (fresh sliced)', 'fruit-fresh', [r'^strawberr'], ka='Strawberries (fresh sliced)',
    none=[r'frozen', r'canned', r'syrup', DISH, r'juice', r'milk'], m_any=[r'slice'],
    sources_exclude=['almanac'], note='Raw strawberries, sliced.'))
A(V('strawberries-whole', 'Strawberries (fresh, whole)', 'fruit-fresh', [r'^strawberr'],
    none=[r'frozen', r'canned', r'syrup', DISH, r'juice', r'milk'], m_any=[r'whole'],
    m_none=[r'pint as purchased'], note='Whole hulled raw strawberries.'))
A(V('strawberries-halved', 'Strawberries (fresh, halved)', 'fruit-fresh', [r'^strawberr'],
    none=[r'frozen', r'canned', r'syrup', DISH, r'juice', r'milk'], m_any=[r'halves'], note='Raw, halved.'))
A(V('strawberries-pureed', 'Strawberries (puréed)', 'fruit-fresh', [r'^strawberr'],
    none=[r'frozen', r'canned', r'syrup', DISH, r'juice', r'milk'], m_any=[r'pure'], note='Raw strawberries puréed.'))
A(V('strawberries-frozen', 'Strawberries (frozen, whole, unsweetened)', 'fruit-fresh', [r'^strawberr', r'frozen'],
    none=[r'(?<!un)sweetened', DISH], m_any=[r'unthawed|frozen'], note='Frozen unsweetened, unthawed.'))
A(V('cranberries-fresh', 'Cranberries (fresh or frozen)', 'fruit-fresh', [r'cranberr'], ka='Cranberries (fresh or frozen)',
    none=[r'dried', r'juice', r'sauce', r'relish', r'beans', r'lingonberry', r'cheese', DISH],
    m_none=[r'chopped'], note='Whole raw cranberries.'))
A(V('cranberries-chopped', 'Cranberries (fresh, chopped)', 'fruit-fresh', [r'^cranberr', r'raw'],
    none=[r'lingonberry'], m_any=[r'chopped'], note='Raw cranberries, chopped.'))
A(V('cranberries-dried', 'Cranberries (dried)', 'fruit-dried', [r'cranberr', r'dried'], ka='Cranberries (dried)',
    none=[DISH], note='Sweetened dried cranberries.'))
A(V('cherries-fresh-pitted', 'Cherries (fresh, pitted, chopped)', 'fruit-fresh', [r'^cherr'],
    ka='Cherries (fresh, pitted, chopped)', any=[r'raw'], none=[r'acerola|chokecherr|groundcherr|surinam', DISH],
    m_any=[r'pitted|without pits'], m_none=[r'not pitted', r'with pits'],
    note='Raw sweet or sour cherries without pits (sources give whole pitted, none chopped).'))
A(V('cherries-frozen', 'Cherries (frozen)', 'fruit-fresh', [r'^cherr', r'frozen'], ka='Cherries (frozen)',
    none=[r'(?<!un)sweetened', DISH], m_none=[r'(?<!un)thawed'], note='Frozen unsweetened pitted cherries, unthawed.'))
A(V('cherries-canned-drained', 'Cherries (canned, pitted, drained)', 'fruit-canned', [r'cherr'],
    any=[r'canned.*drained', r'drained.*canned', r'canned cherries, drained'],
    none=[DISH, r'syrup only', r'^cherry, sweet, canned, heavy syrup, drained'],
    note='Canned pitted cherries, drained (tart/sour water pack or sweet in syrup). CNF "Cherry, sweet, canned, heavy syrup, '
         'drained" excluded: its 1.07 g/ml equals the undrained pack, so the label looks wrong (USDA SR drained = 0.76).'))
A(V('cherries-dried', 'Cherries (dried)', 'fruit-dried', [r'cherr', r'dried'], ka='Cherries (dried)',
    none=[r'acerola', DISH, r'tomato']))
A(V('cherries-candied', 'Cherries (candied)', 'fruit-dried', [r'cherr', r'glac|candied'], ka='Cherries (candied)',
    none=[r'maraschino', DISH], note='Glacé/candied cherries, whole. AUSNUT "glace or maraschino" mixes forms (excluded).'))
A(V('cherries-maraschino', 'Maraschino cherries (drained)', 'fruit-canned', [r'cherr', r'maraschino'],
    none=[r'glac', DISH], note='Maraschino cherries, whole, drained.'))
A(KA_ONLY('cherry-concentrate', 'Cherry Concentrate', 'juice', 'Cherry Concentrate', 'Tart cherry juice concentrate; no source.'))

A(V('peaches-peeled-diced', 'Peaches (peeled and diced)', 'fruit-fresh', [r'^peach'], ka='Peaches (peeled and diced)',
    any=[r'raw'], none=[r'dried', r'canned', r'frozen', DISH], m_any=[r'slice|dice|chopped'],
    note='Raw peach, sliced (no diced/peeled rows exist; USDA slices "with skin").'))
A(V('peaches-canned-drained', 'Peaches (canned, drained)', 'fruit-canned', [r'peach'],
    any=[r'canned.*drained', r'canned peaches, drained'], none=[r'juice only', r'syrup only', DISH],
    note='Canned sliced peaches, drained.'))
A(V('peaches-dried', 'Peaches (dried, chopped)', 'fruit-dried', [r'peach', r'dried'], none=[DISH, r'stewed', r'halves'],
    note='Dried peaches, chopped.'))
A(V('pears-peeled-diced', 'Pears (peeled and diced)', 'fruit-fresh', [r'^pears?\b'], ka='Pears (peeled and diced)',
    any=[r'raw'], none=[r'asian', r'nashi', r'prickly', r'dried', DISH], m_any=[r'cube|dice|cubed'],
    note='Raw pear cubes/diced (AUSNUT "sliced or cubed" mixes forms; excluded via m_any on cubes only).'))
A(V('pears-sliced', 'Pears (sliced)', 'fruit-fresh', [r'^pears?\b'], any=[r'raw'],
    none=[r'asian', r'nashi', r'prickly', r'dried', DISH, r'pass 2|nfy'], m_any=[r'slice'], m_none=[r'cube'],
    note='Raw pear, sliced.'))
A(V('pineapple-crushed-drained', 'Pineapple (crushed, drained)', 'fruit-canned', [r'^pineapple'],
    ka='Pineapple (crushed, drained)', any=[r'drained'], m_any=[r'crushed'], none=[DISH],
    note='Canned crushed pineapple, drained.'))
A(V('pineapple-crushed-undrained', 'Pineapple (crushed, canned in juice, undrained)', 'fruit-canned', [r'^pineapple', r'canned'],
    any=[r'juice pack, solids and liquid', r'canned in pineapple juice$'], none=[DISH, r'drained'],
    note='Canned in juice, solids and liquid (crushed/chunks/diced share one value).'))
A(V('pineapple-diced', 'Pineapple (fresh or canned, diced)', 'fruit-fresh', [r'^pineapple'],
    ka='Pineapple (fresh or canned, diced)', any=[r'raw', r'peeled, raw', r'drained'],
    none=[r'juice(?!.*drained)', r'frozen', r'dried', DISH, r'syrup, drained'],
    m_any=[r'chunk', r'dice', r'chopped'], m_none=[r'crushed', r'slices'],
    note='Raw pineapple chunks/diced and canned juice-pack chunks, drained.'))
A(V('pineapple-dried', 'Pineapple (dried)', 'fruit-dried', [r'^pineapple', r'dried'], ka='Pineapple (dried)', none=[DISH]))
A(V('mango-diced', 'Mango (fresh, diced)', 'fruit-fresh', [r'^mango'], any=[r'raw'], none=[r'dried', DISH],
    m_any=[r'piece|slice|dice|chopped'], note='Raw mango pieces.'))
A(V('mango-dried', 'Mango (dried)', 'fruit-dried', [r'^mango', r'dried'], none=[DISH]))
A(V('rhubarb-sliced', 'Rhubarb (sliced)', 'fruit-fresh', [r'rhubarb'], ka='Rhubarb (sliced, 1/2" slices)',
    any=[r'raw'], none=[r'frozen', r'(?<!un)cooked', DISH], note='Raw rhubarb, diced/sliced stalk.'))
A(V('passion-fruit-puree', 'Passion fruit purée', 'juice', [r'passion'], ka='Passion fruit purée',
    any=[r'pulp', r'granadilla', r'passion fruit, (purple, )?raw'], none=[r'juice', DISH],
    note='Passion fruit pulp (raw pulp with seeds, or canned/frozen pulp).'))
A(V('passion-fruit-juice', 'Passion fruit juice', 'juice', [r'passion', r'juice'], m_none=ICE))

# ---- citrus juices and zest ----------------------------------------------------
A(V('lemon-juice', 'Lemon juice', 'juice', [r'^lemon juice'], ka='Lemon juice',
    none=[r'powder', r'concord|real lemon'], m_none=ICE, note='Fresh or bottled lemon juice.'))
A(V('lime-juice', 'Lime juice (incl. Key lime)', 'juice', [r'^lime juice'], ka='Key Lime Juice',
    none=[r'powder', r'cordial'], m_none=ICE,
    note='Lime juice, fresh or bottled. Key lime juice has no separate source record; treated as same food.'))
A(V('orange-juice', 'Orange juice', 'juice', [r'^orange juice'], none=[r'concentrate(?!.*diluted)', r'undiluted', r'not reconstituted',
    r'calcium', r'beverage', r'light'], m_none=ICE, note='Ready-to-drink or reconstituted orange juice.'))
A(V('orange-juice-concentrate', 'Orange juice concentrate (frozen, undiluted)', 'juice', [r'^orange juice'],
    any=[r'undiluted', r'not reconstituted'], none=[r'calcium']))
A(V('pineapple-juice', 'Pineapple juice', 'juice', [r'^pineapple juice'], none=[r'undiluted'], m_none=ICE))
A(V('cranberry-juice', 'Cranberry juice (unsweetened)', 'juice', [r'^cranberry juice'], none=[r'blend', r'cocktail', r'drink'], m_none=ICE))
A(V('lemon-zest', 'Lemon zest (grated)', 'juice', [r'lemon'], any=[r'lemon peel, raw', r'lemon/lime zest'],
    sources_exclude=['ausnut'],
    note='Freshly grated lemon zest (USDA/CNF "Lemon peel, raw" by tbsp/tsp; Jenny Morris lemon/lime zest). '
         'AUSNUT "Lemon peel, raw" (0.20) excluded: cut not stated, half the USDA value.'))
A(V('orange-zest', 'Orange zest (grated)', 'juice', [r'^orange peel, raw'], note='Freshly grated orange zest.'))
A(KA_ONLY('lemon-juice-powder', 'Lemon Juice Powder', 'juice', 'Lemon Juice Powder', 'KA product; no source.'))
A(KA_ONLY('lime-juice-powder', 'Lime Juice Powder', 'juice', 'Lime Juice Powder', 'KA product; no source.'))

# ---- dried fruit ---------------------------------------------------------------
RAISIN = [r'^raisins?\b|^sultanas?\b|golden raisins|seedless \(sultana\)|^sun-maid']
A(V('raisins-loose', 'Raisins (loose)', 'fruit-dried', RAISIN, ka='Raisins (loose)',
    none=[DISH, r'chocolate', r'rice with'], m_any=[r'not packed', r'unpacked'],
    note='Only rows explicitly "not packed"/"unpacked". Rows with unstated packing are excluded (see raisins-unspecified).'))
A(V('raisins-packed', 'Raisins (packed)', 'fruit-dried', RAISIN, ka='Raisins (packed)',
    none=[DISH, r'chocolate'], m_any=[r'(?<!not )(?<!un)packed'], m_none=[r'not packed', r'unpacked']))
A(V('raisins-unspecified', 'Raisins (packing not stated)', 'fruit-dried', RAISIN + [r'.'],
    none=[DISH, r'chocolate', r'rice with'], m_none=[r'packed'],
    note='Raisin/sultana rows with no packing stated; kept separate rather than forced into loose/packed.'))
A(V('currants-dried', 'Currants', 'fruit-dried', [r'currant'], ka='Currants',
    any=[r'zante', r'^currants?$', r'currant, dried', r'currants, dried'], none=[r'black, raw|red and white|fresh', DISH],
    note='Dried Zante currants.'))
A(V('apricots-dried', 'Apricots (dried, diced)', 'fruit-dried', [r'apricot', r'dried|dehydrated'], ka='Apricots (dried, diced)',
    none=[r'stewed', r'(?<!un)cooked', r'halves', r'low.moisture|dehydrated', DISH, r'glac'], m_none=[r'halves'],
    sources_exclude=['umn-extension'],
    note='Dried apricots, chopped (halves excluded).'))
A(V('apricots-dried-halves', 'Apricots (dried, halves)', 'fruit-dried', [r'apricot'], any=[r'apricot halves', r'apricots, dried'],
    none=[r'stewed', r'(?<!un)cooked', r'low.moisture'], m_any=[r'halves|^\s*1 cup'], note='Whole dried apricot halves.'))
A(V('dates-chopped', 'Dates (chopped)', 'fruit-dried', [r'^dates?\b'], ka='Dates (chopped)',
    any=[r'chopped', r'cut up', r'deglet', r'domestic'], none=[DISH], m_any=[r'chopped|cut', r''],
    sources_exclude=['almanac', 'msstate-extension'],
    note='Pitted dates, chopped.'))
A(V('dates-pitted-whole', 'Dates (pitted, whole)', 'fruit-dried', [r'^dates?, (pitted|seeded)'], none=[r'cut up', DISH],
    note='Whole pitted dates (Jenny Morris; Women\'s Weekly "seeded").'))
A(V('figs-dried-chopped', 'Figs (dried, chopped)', 'fruit-dried', [r'^figs?\b', r'dried'], ka='Figs (dried, chopped)',
    none=[r'stewed', r'(?<!un)cooked', DISH, r'uncooked'],
    note='Dried figs, chopped (NMSU "cut fine"); FNDDS/AUSNUT do not state the cut.'))
A(V('figs-dried-whole', 'Figs (dried, whole)', 'fruit-dried', [r'^figs, dried, uncooked'], note='Whole dried figs by the cup.'))
A(V('prunes', 'Prunes (pitted)', 'fruit-dried', [r'prune|plums, dried'], none=[r'juice', r'puree', r'canned', r'stewed',
    r'with seeds', DISH, r'(?<!un)cooked', r'low-moisture|dehydrated'], sources_exclude=['umn-extension', 'ucanr-extension', 'ausnut'],
    note='Dried pitted prunes, whole. Rows not stating pitted (UMN, UCANR "whole", AUSNUT) excluded.'))
A(V('prune-puree', 'Prune purée', 'fruit-dried', [r'^prune puree'], note='Prune purée/lekvar-style fat replacer.'))
A(V('dried-fruit-mixed', 'Mixed dried fruit', 'fruit-dried', [r'mixed dried fruit|^dried fruit$'], note='Mixed dried vine fruit/peel blend.'))
A(V('candied-peel-mixed', 'Candied citrus peel (mixed, chopped)', 'fruit-dried', [r'mixed peel|candied fruit or peels'],
    note='Mixed candied peel. NMSU row covers "candied fruit or peels" (mixed). KA Candied Lemon/Orange Peel, Mini Diced Ginger, '
         'Boiled cider and Lemon Crumbles are left to the sweets catalog, which already claims them.'))
A(V('glace-fruit', 'Glacé apricots/peaches (chopped)', 'fruit-dried', [r'glac'], any=[r'apricot|peach'],
    note='Glacé (candied) apricots or peaches.'))
for _id, _ka in [('fruit-blend-bakers', "Baker's Fruit Blend"), ('fruit-blend-fruitcake', 'Fruitcake Fruit Blend'),
                 ('fruit-blend-tropical', 'Tropical Fruit Blend'), ('fruit-blend-yuletide', 'Yuletide Cheer Fruit Blend')]:
    A(KA_ONLY(_id, _ka, 'fruit-dried', _ka, 'KA-branded dried/candied fruit blend; no generic equivalent.'))

# ---- purées --------------------------------------------------------------------
A(V('pumpkin-puree', 'Pumpkin purée', 'vegetable', [r'pumpkin'], ka='Pumpkin purée',
    any=[r'canned', r'pur[eé]e'], none=[r'pie', r'seed', r'spice', DISH],
    note='Canned solid-pack pumpkin purée (not pie filling).'))
A(V('sweet-potatoes-mashed', 'Mashed sweet potatoes', 'vegetable', [r'sweet ?potato'], ka='Mashed sweet potatoes',
    any=[r'mashed', r'(?<!un)cooked', r'baked', r'boiled', r'vacuum pack'], none=[r'leaves', r'fat added', r'(?<!no )added fat',
    r'ns as to fat', r'candied', r'frozen', r'tots', r'paste', DISH, r'flesh, without salt$'],
    m_any=[r'mash', r'^\s*(1 cup|250 ml|125 ml|100 ml)\s*(cnf|$)'], m_none=[r'piece'],
    note='Cooked (baked/boiled) or canned sweet potato, mashed, no added fat. USDA SR boiled-mashed (1.39) and '
         'baked-mashed (0.85) bracket the canned/FNDDS ~1.06-1.08; both are as published.'))
A(V('carrots-pureed', 'Carrots (cooked and puréed)', 'vegetable', [r'^carrots?'], ka='Carrots (cooked and puréed)',
    none=[NOFAT, r'glazed', DISH, r'reduced sodium'], m_any=[r'mash|pur'],
    note='Cooked or canned-drained carrots, mashed; no added fat.'))
A(V('mashed-potatoes', 'Mashed potatoes', 'vegetable', [r'potato', r'mashed'], ka='Mashed potatoes',
    none=[r'sweet', r'gravy', r'fast food', r'restaurant', r'school', r'dry form', r'flakes', r'granules',
    r'dried powder', r'dehydrated', r'from dry mix', DISH],
    note='Prepared mashed potatoes from fresh (home-prepared with milk, or ready-to-eat). Instant (flakes/granules) excluded.'))
A(V('potato-flakes', 'Dried potato flakes (instant mashed potatoes)', 'vegetable', [r'potato'],
    ka='Dried potato flakes (instant mashed potatoes)', any=[r'flakes'], none=[r'prepared', DISH, r'granules'],
    note='Dry instant potato flakes (not granules).'))
A(V('potato-shredded', 'Potatoes (raw, shredded)', 'vegetable', [r'potato \(shredded\)'], note='Raw shredded potato.'))
A(V('potatoes-diced', 'Potatoes (raw, diced)', 'vegetable', [r'^potato'], any=[r'raw'],
    none=[r'sweet', r'skin, raw$', DISH], m_any=[r'dice'], note='Raw potato, diced.'))

# ---- vegetables ----------------------------------------------------------------
A(V('carrots-diced', 'Carrots (diced)', 'vegetable', [r'^carrots?'], ka='Carrots (diced)',
    any=[r'raw', r'^carrots$'], none=[r'baby', r'purple|yellow', DISH, r'(?<!un)cooked'], m_any=[r'chopped|dice'],
    note='Raw carrot, chopped/diced.'))
A(V('carrots-grated', 'Carrots (grated)', 'vegetable', [r'^carrots?'], ka='Carrots (grated)',
    none=[r'baby', DISH, r'(?<!un)cooked', r'purple|yellow', r'chopped'], any=[r'raw', r'grated', r'shredded'],
    m_any=[r'grated|shredded', r'^\s*(one|1) cup\b(?!,)', r'density in g/ml'], m_none=[r'chopped', r'slice', r'strip'],
    sources_exclude=['usda-fndds', 'instacart'],
    note='Raw carrot, grated/shredded.'))
A(V('carrots-sliced', 'Carrots (sliced)', 'vegetable', [r'^carrots?', r'raw'], none=[r'baby', DISH],
    m_any=[r'slice'], note='Raw carrot slices/strips.'))
A(V('celery-diced', 'Celery (diced)', 'vegetable', [r'^celery, raw'], ka='Celery (diced)', m_any=[r'chopped|dice'],
    note='Raw celery, chopped/diced.'))
A(V('zucchini-shredded', 'Zucchini (shredded)', 'vegetable', [r'zucchini'], ka='Zucchini (shredded)',
    any=[r'shredded|grated', r'^zucchini$'], none=[DISH], m_any=[r'grated|shredded', r'^\s*1 cup\b(?!,)'],
    sources_exclude=['instacart'], note='Raw zucchini, grated/shredded.'))
A(V('zucchini-sliced', 'Zucchini (sliced)', 'vegetable', [r'zucchini'], any=[r'raw', r'sliced'],
    none=[r'(?<!un)cooked', r'baby', r'frozen', DISH, r'golden'], m_any=[r'slice'], note='Raw zucchini, sliced.'))
A(V('zucchini-chopped', 'Zucchini (chopped)', 'vegetable', [r'zucchini', r'raw'], none=[r'(?<!un)cooked', DISH],
    m_any=[r'chopped'], note='Raw zucchini, chopped.'))
A(V('onions-diced', 'Onions (fresh, diced)', 'vegetable', [r'^onions?\b'], ka='Onions (fresh, diced)',
    any=[r'raw', r'^onions?(\s*\(chopped\))?$', r'cubed'], none=[r'spring', r'green', r'welsh', r'young', r'powder', r'fried',
    r'minced', r'^onions, chopped$', r'(?<!un)cooked', r'canned', r'frozen', DISH, r'ring'],
    m_any=[r'chopped|dice|cube', r'^\s*(one|1) cup\b(?!,)'], sources_exclude=YIELD_SRC,
    note='Raw onion chopped/diced. FAO "Onions, chopped/minced" (0.22/0.13) look like dried onion and are excluded.'))
A(V('onions-sliced', 'Onions (fresh, sliced)', 'vegetable', [r'^onions?, (raw|sweet, raw)'], m_any=[r'slice'],
    note='Raw onion, sliced.'))
A(V('scallions-sliced', 'Scallions (sliced)', 'vegetable', [r'scallion|spring onion|onion, spring|onions, green, raw'],
    ka='Scallions (sliced)', none=[r'(?<!un)cooked', DISH], note='Scallions/green onions incl. tops and bulb, chopped/sliced.'))
A(V('leeks-diced', 'Leeks (diced)', 'vegetable', [r'^leeks?\b'], ka='Leeks (diced)', any=[r'raw'], none=[r'(?<!un)cooked'],
    note='Raw leek (white and light green), chopped.'))
A(V('shallots-sliced', 'Shallots (peeled and sliced)', 'vegetable', [r'^shallots?'], ka='Shallots (peeled and sliced)',
    none=[r'freeze-dried', r'dried', DISH], note='Raw shallots; sources give chopped (tbsp/cup).'))
A(V('garlic-minced', 'Garlic (minced)', 'vegetable', [r'^garlic'], ka='Garlic (minced)',
    any=[r'raw'], none=[r'(?<!un)cooked', r'powder', r'flakes', r'bread', r'sauce', DISH], m_any=[r'tsp|teaspoon|tbsp|tablespoon|minced'],
    note='Raw garlic, minced, by teaspoon/tablespoon.'))
A(V('garlic-cloves-peeled', 'Garlic (peeled and sliced)', 'vegetable', [r'^garlic'], ka='Garlic (peeled and sliced)',
    any=[r'raw'], none=[r'(?<!un)cooked', r'powder', r'flakes', r'bread', r'sauce', DISH], m_none=[r'tsp|teaspoon|tbsp|tablespoon|minced'],
    note='Raw peeled garlic cloves measured by the cup (whole/sliced cloves; sources do not say sliced).'))
A(KA_ONLY('garlic-cloves-in-skin', 'Garlic (cloves, in skin for roasting)', 'vegetable', 'Garlic (cloves, in skin for roasting)',
          'Unpeeled cloves by volume; no source.'))
A(V('ginger-fresh-sliced', 'Ginger (fresh, sliced)', 'vegetable', [r'^ginger root, raw'], ka='Ginger (fresh, sliced)',
    m_none=[r'tsp|teaspoon|tbsp|tablespoon'],
    note='Raw ginger root; USDA "1 cup slices (1\" dia)" and CNF slices.'))
A(V('ginger-fresh-grated', 'Ginger (fresh, grated)', 'vegetable', [r'^ginger root, raw'], m_any=[r'tsp|teaspoon|tbsp|tablespoon|grated'],
    note='Raw ginger, by tsp/tbsp (grated/minced).'))
A(V('bell-peppers', 'Bell peppers (fresh, chopped)', 'vegetable', [r'pepper'], ka='Bell peppers (fresh)',
    any=[r'peppers, sweet, (green|red|yellow), raw', r'^bell peppers?$'], none=[DISH, r'frozen', r'(?<!un)cooked', r'canned', r'sauteed'],
    m_any=[r'chopped|dice', r'^\s*1 cup\b(?!,)'], m_none=[r'slice', r'ring', r'tablespoon'],
    note='Raw bell pepper, chopped (USDA "1 cup, chopped"). Sliced (much lighter) excluded.'))
A(V('jalapenos-chopped', 'Jalapeños (fresh, chopped)', 'vegetable', [r'jalape'], any=[r'raw'], none=[r'canned', DISH],
    note='Raw jalapeño slices/chopped.'))
A(V('green-chiles-canned', 'Green chiles (canned, chopped)', 'vegetable', [r'^peppers?, (hot )?chili, green', r'canned'],
    none=[DISH], note='Canned chopped green chiles, solids and liquid.'))
A(V('mushrooms-sliced', 'Mushrooms (sliced)', 'vegetable', [r'mushroom'], ka='Mushrooms (sliced)',
    any=[r'white', r'crimini', r'^mushrooms?(\s*\(sliced\))?$'], none=[r'(?<!un)cooked', r'stir-fried', r'grilled', r'canned',
    r'portabella', DISH], m_any=[r'slice', r'pieces'], m_none=[r'whole'],
    note='Raw white/cremini mushrooms, sliced or pieces.'))
A(V('mushrooms-chopped', 'Mushrooms (chopped)', 'vegetable', [r'mushrooms? \(chopped\)|mushrooms?, (portabella|maitake), raw'],
    m_any=[r'dice|chopped|one cup'], note='Raw mushrooms, chopped/diced.'))
A(V('mushrooms-canned', 'Mushrooms (canned, drained)', 'vegetable', [r'^mushrooms, canned, drained'],
    note='Canned button mushroom pieces, drained.'))
A(V('mushrooms-whole', 'Mushrooms (whole)', 'vegetable', [r'mushroom', r'raw'], any=[r'white', r'crimini'],
    m_any=[r'whole'], note='Raw whole button/cremini mushrooms.'))
A(V('olives-sliced', 'Olives (sliced)', 'vegetable', [r'olive'], ka='Olives (sliced)', any=[r'ripe, canned'],
    m_any=[r'chopped or sliced|slice', r'tbsp|tablespoon|^\s*15 ml'],
    note='Canned ripe (black) olives, sliced/chopped. USDA/CNF "1 tbsp"/15 ml rows included (a spoon of olives implies cut).'))
A(V('olives-whole-pitted', 'Olives (whole, pitted)', 'vegetable', [r'olive'],
    any=[r'seeds removed', r'kalamata'], none=[r'oil', r'tapenade'],
    note='Whole pitted olives (Women\'s Weekly "seeds removed"; Jenny Morris kalamata, pit status not stated).'))
A(V('sundried-tomatoes-dry', 'Sundried tomatoes (dry pack)', 'vegetable', [r'sun-dried|sundried|sun dried'],
    ka='Sundried tomatoes (dry pack)', none=[r'in oil', r'oil pack', r'packed in oil', r'pepper', DISH], note='Dry-pack (not oil) sun-dried tomatoes.'))
A(V('sundried-tomatoes-oil', 'Sundried tomatoes (oil-packed, drained)', 'vegetable', [r'sun-dried|sundried'],
    any=[r'in oil', r'oil pack'], none=[DISH], note='Oil-packed sun-dried tomatoes, drained.'))
A(V('tomato-paste', 'Tomato paste', 'vegetable', [r'tomato'], ka='Tomato paste', any=[r'paste'], none=[DISH, r'sauce'],
    note='Canned tomato paste.'))
A(V('tomato-puree', 'Tomato purée', 'vegetable', [r'tomato'], any=[r'pur[eé]e'], none=[DISH, r'paste'],
    note='Canned tomato purée.'))
A(V('tomatoes-canned-diced', 'Tomatoes (canned, diced)', 'vegetable', [r'^tomato'], any=[r'canned'],
    none=[r'(?<!un)cooked', r'paste', r'pur', r'sauce', r'stewed', r'with', DISH, r'sun', r'crushed', r'whole'],
    note='Canned diced tomatoes with juice.'))
A(V('tomatoes-fresh-chopped', 'Tomatoes (fresh, chopped)', 'vegetable', [r'^tomato'], any=[r'red, ripe, raw', r'\(dice\)', r'^tomatoes, raw$'],
    none=[DISH], m_any=[r'chopped|dice|slice|one cup|^\s*1 cup\s*$'], m_none=[r'slice'], note='Raw red tomato, chopped/diced.'))
A(V('tomatoes-cherry', 'Tomatoes (cherry or grape, whole)', 'vegetable', [r'tomato'], any=[r'cherry', r'grape'],
    none=[DISH], note='Whole cherry/grape tomatoes.'))
A(V('pizza-sauce', 'Pizza sauce', 'vegetable', [r'pizza'], ka='Pizza sauce', any=[r'sauce'], none=[r'pizza with', r'topping', r'rolls'],
    note='Canned/jarred pizza sauce.'))
A(V('pasta-sauce', 'Marinara/pasta sauce', 'vegetable', [r'pasta sauce|marinara|spaghetti sauce'], none=[r'with meat', r'mushroom', DISH],
    note='Jarred tomato pasta sauce.'))
A(V('basil-pesto', 'Basil pesto', 'vegetable', [r'pesto'], ka='Basil pesto', note='Prepared basil pesto.'))
A(V('corn-kernels', 'Corn (fresh or frozen)', 'vegetable', [r'corn'], ka='Corn (fresh or frozen)',
    any=[r'^corn, sweet, (white|yellow), raw', r'frozen, kernels cut off cob, unprepared', r'^corn, raw', r'corn kernels',
         r'^corn, whole kernel', r'^corn$'],
    none=[r'canned', r'(?<!un)cooked', r'boiled'], note='Raw or frozen (unprepared) sweet corn kernels.'))
A(V('corn-canned-drained', 'Corn (canned, drained)', 'vegetable', [r'^corn, sweet'], any=[r'drained'],
    none=[r'(?<!un)cooked', r'boiled'], note='Canned whole-kernel corn, drained (incl. rinsed).'))
A(V('corn-creamed', 'Creamed corn', 'vegetable', [r'^corn'], any=[r'cream style', r'^corn, creamed'], none=[DISH],
    note='Canned cream-style corn.'))
A(V('spinach-raw', 'Spinach (fresh, chopped)', 'vegetable', [r'^spinach'], any=[r'raw', r'^spinach$'], none=[r'(?<!un)cooked', DISH],
    m_any=[r'chopped|cup raw|^\s*1 cup\s*$'], note='Raw spinach leaves, loosely packed/chopped.'))
A(V('spinach-frozen', 'Spinach (frozen, chopped)', 'vegetable', [r'^spinach, frozen'], none=[r'(?<!un)cooked', r'boiled'],
    note='Frozen chopped spinach, unprepared.'))

# ---- fresh herbs ---------------------------------------------------------------
A(V('chives-fresh', 'Chives (fresh)', 'herb', [r'^chives'], ka='Chives (fresh)', any=[r'raw|fresh'],
    note='Fresh chives, chopped.'))
A(V('parsley-fresh', 'Parsley (fresh, chopped)', 'herb', [r'^parsley'], any=[r'raw|fresh'], none=[r'dried'],
    m_none=[r'sprig'], note='Fresh parsley, chopped.'))
A(V('basil-fresh', 'Basil (fresh, chopped)', 'herb', [r'^basil'], any=[r'raw|fresh'], m_any=[r'chopped'],
    note='Fresh basil, chopped. Whole leaves excluded.'))
A(V('basil-fresh-leaves', 'Basil (fresh, whole leaves)', 'herb', [r'^basil'], any=[r'raw|fresh'], m_any=[r'leaves|whole'],
    note='Fresh basil whole leaves, loosely packed.'))
A(V('cilantro-fresh', 'Cilantro (fresh)', 'herb', [r'^cilantro|coriander \(cilantro\) leaves'], any=[r'raw'], note='Fresh cilantro leaves.'))
A(V('dill-fresh', 'Dill (fresh)', 'herb', [r'^dill weed, fresh'], note='Fresh dill sprigs.'))
A(V('rosemary-fresh', 'Rosemary (fresh)', 'herb', [r'^rosemary, fresh'], note='Fresh rosemary leaves.'))
A(V('thyme-fresh', 'Thyme (fresh)', 'herb', [r'^thyme, fresh'], note='Fresh thyme leaves.'))
A(V('mint-fresh', 'Mint (fresh)', 'herb', [r'spearmint, fresh|peppermint, fresh|^mint'], none=[r'dried', DISH, r'julep'], note='Fresh mint leaves.'))

# ---- liquids -------------------------------------------------------------------
A(V('water', 'Water', 'liquid', [r'^water\b|beverages, water, (tap|bottled, generic)|^water, (tap|bottled)'],
    ka='Water', none=[r'chesnut|chestnut|convolvulus|cress|melon|baby|tonic|enhanced|vodka|mineral|\bice\b|flavor|carbonated|sweetened|fruit'],
    m_none=ICE + [r'liter'], note='Plain tap/bottled water. Mineral water and "milk, water, juice" combos excluded.'))
A(V('coffee-brewed', 'Coffee (brewed)', 'coffee', [r'coffee'], any=[r'coffee, brewed', r'coffee, brewed, prepared with tap water',
    r'^coffee$'], none=[r'decaf', r'chicory', r'espresso', r'iced', r'pre-sweetened', r'flavored', DISH], m_none=ICE,
    note='Brewed coffee, black.'))
A(V('espresso-brewed', 'Espresso (brewed)', 'coffee', [r'espresso'], none=[r'decaf', r'powder', DISH], m_none=ICE))
A(V('beer', 'Beer', 'liquid', [r'beer'], none=[r'nonalcoholic|non-alcoholic|light|root beer|ginger beer|higher alcohol|budweiser|lemonade'],
    note='Regular beer (degassed vs foamy not distinguished by sources).'))
A(V('wine-red', 'Wine (red)', 'liquid', [r'wine, table, red'], m_none=ICE))
A(V('wine-white', 'Wine (white)', 'liquid', [r'wine, table, white'], none=[r'late harvest'], m_none=ICE))
A(V('wine-generic', 'Wine (table, unspecified)', 'liquid', [r'wine, table, all|^wine$|wine, cooking'], m_none=ICE))
A(V('spirits-80', 'Distilled spirits, 80 proof (rum, bourbon, brandy)', 'liquid', [r'distilled|^rum$|^whiskey$|^brandy$'],
    none=[r'100 proof', r'94 proof', r'90 proof', r'86 proof', r'water', r'vinegar'], m_none=[r'with ice'],
    note='80-proof distilled spirits (rum, whiskey/bourbon, brandy all ~0.94 g/ml).'))
A(V('vinegar-cider', 'Apple cider vinegar', 'liquid', [r'vinegar, cider']))
A(V('vinegar-white', 'White vinegar (distilled)', 'liquid', [r'vinegar, distilled'], note='Distilled white vinegar.'))
A(V('vinegar-generic', 'Vinegar (unspecified)', 'liquid', [r'^vinegar$'], note='Generic vinegar.'))
A(V('vinegar-balsamic', 'Balsamic vinegar', 'liquid', [r'vinegar, balsamic']))
A(V('vinegar-red-wine', 'Red wine vinegar', 'liquid', [r'vinegar, red wine']))

# =================================================================================
# COUNT entries
# =================================================================================
# ---- eggs ----
EGG_SIZES = ['jumbo', 'extra large', 'large', 'medium', 'small']
for sz in EGG_SIZES:
    slug = sz.replace(' ', '-')
    A(C(f'egg-whole-{slug}', f'Egg, whole ({sz}, without shell)', 'egg',
        [r'^egg,? (chicken, )?whole,? (fresh or frozen, )?raw|^egg$|^egg, whole, raw, fresh'], sizes=[sz],
        none=[r'frozen, pasteurized|salted|duck|goose|quail|turkey'],
        sources=None, ka=('Egg (fresh)' if sz == 'large' else None),
        note='Edible portion (shell removed): USDA SR / CNF, Baker Bettie (large).'))
    A(C(f'egg-inshell-{slug}', f'Egg, whole ({sz}, in shell, USDA minimum)', 'egg', [r'shell eggs'], sizes=[sz], group_ok=True,
        note='USDA AMS consumer grade minimum net weight per dozen / 12, IN SHELL. A floor, not an average.'))
A(C('egg-whole-nfs', 'Egg, whole (size not stated, without shell)', 'egg', [r'^egg, (chicken, )?whole, raw$'],
    sizes=[''], note='FNDDS "1 egg" (= large) and AUSNUT "egg" (Australian standard ~50-55 g egg).'))
for sz in EGG_SIZES:
    slug = sz.replace(' ', '-')
    A(C(f'egg-white-{slug}', f'Egg white ({sz})', 'egg', [r'^egg,? (chicken, )?white|^egg white$'], sizes=[sz],
        none=[r'dried', r'frozen, pasteurized', r'(?<!un)cooked'], sources_exclude=['bakerbettie'], ka=('Egg white (fresh)' if sz == 'large' else None),
        note='Raw white of one egg. Baker Bettie excluded: its white/yolk values are swapped (15 g white, 35 g yolk).'))
    A(C(f'egg-yolk-{slug}', f'Egg yolk ({sz})', 'egg', [r'^egg,? (chicken, )?yolk|^egg yolk$'], sizes=[sz],
        none=[r'frozen, pasteurized', r'(?<!un)cooked', r'salted', r'sugared'], sources_exclude=['bakerbettie'], ka=('Egg yolk (fresh)' if sz == 'large' else None),
        note='Raw yolk of one egg. Baker Bettie excluded (values swapped).'))
A(C('egg-white-nfs', 'Egg white (size not stated)', 'egg', [r'^egg, (chicken, )?white|^egg, white only, raw'],
    sizes=[''], none=[r'dried', r'(?<!un)cooked', r'pasteurized'], note='FNDDS/AUSNUT one egg white, unsized.'))
A(C('egg-yolk-nfs', 'Egg yolk (size not stated)', 'egg', [r'^egg, (chicken, )?yolk|^egg, yolk only, raw'],
    sizes=[''], none=[r'(?<!un)cooked', r'frozen', r'babyfood', r'cereal'], note='FNDDS/AUSNUT one yolk, unsized.'))

# ---- butter ----
A(C('butter-stick', 'Butter (1 stick, US)', 'fat', [r'butter'], m_any=[r'stick'],
    none=[r'pretzel|whipped|peanut|nutter|shortening|margarine|crisco|apple|replacement|cookie|cocoa|almond|cashew'],
    note='One US stick = 1/2 cup = 8 tablespoons = 4 oz nominal (113.4 g); 1 tablespoon (stick marking) = 1/8 stick.'))
A(C('butter-pat', 'Butter (1 pat)', 'fat', [r'^butter, (salted|without salt|regular|unsalted|stick|nfs)'], m_any=[r'\bpat\b'],
    note='One restaurant pat (~1 tsp).'))

# ---- fruit (whole) ----
BANANA = [r'^bananas?(, raw|, cavendish)']
for sz in ['extra large', 'large', 'medium', 'small']:
    A(C(f'banana-{sz.replace(" ", "-")}', f'Banana ({sz}, peeled)', 'fruit-fresh', BANANA, sizes=[sz],
        m_none=PART_M, note='Edible portion (peel removed), USDA SR/CNF/AUSNUT. USDA "extra small" excluded from small.'))
A(C('banana-nfs', 'Banana (size not stated, peeled)', 'fruit-fresh', BANANA, sizes=[''], m_none=PART_M + [r'lady finger'],
    note='FNDDS "1 banana" (126 g edible).'))
APPLE = [r'^apples?(, raw| \(|$|, (fuji|gala|golden|granny|red|green|pink|royal|jonath|bonza|unpeeled|peeled))']
for sz in ['extra large', 'large', 'medium', 'small']:
    A(C(f'apple-{sz.replace(" ", "-")}', f'Apple ({sz}, with skin, cored)', 'fruit-fresh', APPLE, sizes=[sz],
        none=[r'without skin', r'\bpeeled', r'dried', r'juice'], m_none=PART_M,
        note='USDA/CNF "raw, with skin" edible portion (core removed); AUSNUT unpeeled. Peeled has its own entry.'))
    if sz != 'extra large':
        A(C(f'apple-peeled-{sz}', f'Apple ({sz}, peeled and cored)', 'fruit-fresh', APPLE, sizes=[sz],
            any=[r'without skin', r', peeled'], none=[r'unpeeled'], m_none=PART_M,
            note='Edible flesh only of one apple (USDA/CNF "without skin", AUSNUT peeled).'))
PEAR = [r'^pears?(, raw|$|, (bosc|green|red|bartlett|peeled|unpeeled|brown|nfs))']
for sz in ['extra large', 'large', 'medium', 'small']:
    A(C(f'pear-{sz.replace(" ", "-")}', f'Pear ({sz})', 'fruit-fresh', PEAR, sizes=[sz],
        none=[r'asian', r'nashi', r'dried', r'peeled, raw'], m_none=PART_M + [r'skinned'],
        note='Whole raw pear, edible portion (core removed), with skin.'))
PEACH = [r'^peach(es)?(, raw|, (yellow|white))']
for sz in ['extra large', 'large', 'medium', 'small']:
    A(C(f'peach-{sz.replace(" ", "-")}', f'Peach ({sz})', 'fruit-fresh', PEACH, sizes=[sz],
        none=[r'dried', r'canned'], m_none=PART_M, note='Raw peach, edible portion (pit removed). AUSNUT "small/medium" counted as small, "large/extra large" as large.'))
A(C('lemon', 'Lemon (whole, medium)', 'fruit-fresh', [r'^lemons?, (raw|peeled)|^lemon, raw$'],
    m_none=PART_M + [r'2-3/8'], sizes=['', 'medium'],
    note='One medium lemon (~2-1/8" dia). USDA/CNF "without peel" = flesh only; FNDDS "1 fruit" whole.'))
A(C('lemon-large', 'Lemon (whole, large)', 'fruit-fresh', [r'^lemons?, raw'], m_any=[r'2-3/8|large'], m_none=[r'wedge|slice'],
    note='Large lemon (2-3/8" dia), flesh without peel.'))
A(C('lime', 'Lime (whole, edible portion)', 'fruit-fresh', [r'^limes?, (raw|peeled)'], m_none=PART_M, note='One lime (~2" dia).'))
ORANGE = [r'^oranges?, (raw|all commercial|california|florida|peeled|navel|valencia)|^oranges?, raw']
for sz in ['large', 'medium', 'small']:
    A(C(f'orange-{sz}', f'Orange ({sz}, peeled)', 'fruit-fresh', ORANGE, sizes=[sz], none=[r'with peel'],
        m_none=PART_M, note='Peeled edible portion.'))
A(C('orange-nfs', 'Orange (one fruit, ~2-5/8" dia, peeled)', 'fruit-fresh', ORANGE, sizes=[''],
    none=[r'with peel'], m_none=PART_M, note='USDA/CNF "1 fruit (2-5/8\" dia)" style rows (medium-ish, by variety).'))
A(C('date-medjool', 'Date (Medjool, pitted)', 'fruit-dried', [r'date'], any=[r'medjool'], none=[DISH]))
A(C('date-deglet', 'Date (Deglet Noor, pitted)', 'fruit-dried', [r'^dates?\b'], any=[r'deglet', r'domestic', r'^date$'],
    none=[DISH], note='Small dried date (Deglet Noor), ~7-10 g.'))
A(C('apricot-fresh', 'Apricot (fresh)', 'fruit-fresh', [r'^apricots?, raw'], m_none=PART_M, note='Raw, pit removed.'))
A(C('fig-fresh-medium', 'Fig (fresh, medium)', 'fruit-fresh', [r'^figs?, (fresh, )?raw'], sizes=['medium', ''],
    m_none=PART_M))
A(C('mango', 'Mango (whole, edible flesh)', 'fruit-fresh', [r'^mangos?, (raw|peeled)'], sizes=['', 'medium'], m_none=PART_M))
A(C('plum', 'Plum (fresh)', 'fruit-fresh', [r'^plums?, raw'], m_none=PART_M))

# ---- vegetables (whole) ----
CARROT = [r'^carrots?, raw']
for sz in ['large', 'medium', 'small']:
    A(C(f'carrot-{sz}', f'Carrot ({sz})', 'vegetable', CARROT, sizes=[sz], none=[r'baby'], m_none=PART_M,
        note='Raw carrot, trimmed (USDA/CNF ~61 g medium; AUSNUT larger, 129 g medium).'))
A(C('carrot-nfs', 'Carrot (regular, size not stated)', 'vegetable', CARROT, sizes=[''], m_any=[r'regular carrot'],
    note='FNDDS "1 regular carrot".'))
ZUC = [r'zucchini']
for sz in ['large', 'medium', 'small']:
    A(C(f'zucchini-{sz}', f'Zucchini ({sz})', 'vegetable', ZUC, sizes=[sz], none=[r'baby', DISH, r'(?<!un)cooked'], m_none=PART_M,
        note='Raw zucchini, whole (trimmed ends negligible). NMSU 1 medium = 5-6 oz as purchased.'))
SWP = [r'^sweet ?potato']
for sz in ['large', 'medium', 'small']:
    A(C(f'sweet-potato-{sz}', f'Sweet potato ({sz})', 'vegetable', SWP, sizes=[sz],
        none=[r'leaves', r'tots', r'paste', r'canned', r'(?<!un)cooked', r'baked', r'boiled', r'nfs', r'purple|white flesh'],
        m_none=PART_M, note='Raw; AUSNUT peeled/unpeeled orange flesh, CNF 1 medium (5" x 2").'))
A(C('sweet-potato-5in', 'Sweet potato (5" long, raw)', 'vegetable', [r'^sweet potato, raw'], sizes=[''],
    m_any=[r'5" long'], note='USDA SR "1 sweetpotato, 5\" long".'))
POTATO = [r'^potato(es)?, (flesh|red|russet|white|pale|unpeeled|peeled|raw)|^potatoes?, flesh and skin']
for sz in ['large', 'medium', 'small']:
    A(C(f'potato-{sz}', f'Potato ({sz}, raw, with skin)', 'vegetable', POTATO, sizes=[sz],
        none=[r'(?<!un)peeled', r'raw, skin', r'(?<!un)cooked', r'baked'], m_none=PART_M,
        note='Raw potato, flesh and skin (USDA SR russet/white/red; AUSNUT unpeeled).'))
ONION = [r'^onions?(, (raw|mature)|$)']
for sz in ['large', 'medium', 'small']:
    A(C(f'onion-{sz}', f'Onion ({sz})', 'vegetable', ONION, sizes=[sz], ka=None,
        none=[r'spring|green|young|sweet|canned|cooked|powder|dip|ring'], m_none=[r'slice', r'ring', r'^\s*½'],
        note='Yellow/brown cooking onion. USDA/CNF/AUSNUT are peeled edible portion (USDA medium 110 g); '
             'ATK/Nigella/Reluctant Gourmet are as-bought ("before peeling" per Reluctant Gourmet); ATK large 1 lb is an outlier.'))
A(C('onion-nfs', 'Onion (whole, size not stated)', 'vegetable', [r'^onions?, raw$'], sizes=[''], m_any=[r'whole'],
    note='FNDDS "1 whole" (148 g).'))
A(C('onion-sweet', 'Onion (sweet, e.g. Vidalia)', 'vegetable', [r'onions?, sweet, raw'], m_none=[r'nlea']))
A(C('scallion-medium', 'Scallion (medium)', 'vegetable', [r'scallion|onion, spring|onions, green, raw'], sizes=['medium', ''],
    m_none=PART_M, note='One green onion incl. tops and bulb (~15 g).'))
A(C('garlic-clove', 'Garlic (1 clove)', 'vegetable', [r'^garlic, (raw|peeled)'], m_any=[r'clove'], note='One peeled clove (~3 g).'))
A(C('garlic-head', 'Garlic (1 head/bulb)', 'vegetable', [r'^garlic, raw'], m_any=[r'bulb|head'],
    note='CNF "1 bulb" (24 g) is likely a small bulb; whole supermarket heads are typically larger.'))
BELL = [r'peppers?, sweet, (green|red|yellow), raw|sweet bell peppers']
for sz in ['large', 'medium', 'small']:
    A(C(f'bell-pepper-{sz}', f'Bell pepper ({sz})', 'vegetable', BELL, sizes=[sz], m_none=PART_M,
        note='USDA edible portion (stem/seeds removed); UCANR as purchased (1 large = 6-8 oz).'))
A(C('bell-pepper-nfs', 'Bell pepper (regular, size not stated)', 'vegetable', BELL + [r'.'], sizes=[''], m_any=[r'regular'],
    note='FNDDS "1 regular" (120 g).'))
A(C('celery-stalk-medium', 'Celery (1 medium stalk)', 'vegetable', [r'^celery, raw'], sizes=['medium', ''], m_any=[r'stalk'],
    note='7-1/2" to 8" stalk.'))
A(C('leek', 'Leek (whole, trimmed)', 'vegetable', [r'^leeks?\b'], any=[r'raw', r'^leeks$'], m_none=PART_M,
    sizes=['', 'medium'], note='Bulb and lower leaf portion.'))
A(C('jalapeno', 'Jalapeño (1 pepper)', 'vegetable', [r'jalape'], any=[r'raw', r'^peppers, jalapenos$'], m_none=PART_M))
A(C('tomato-medium', 'Tomato (medium)', 'vegetable', [r'^tomato(es)?, (red, ripe, )?raw'], sizes=['medium'], m_none=PART_M,
    note='Raw red tomato, 2-3/5" dia.'))

# ---- package units ----
A(C('yeast-envelope', 'Yeast (1 envelope/packet, active dry or instant)', 'leavener', [r'yeast'],
    any=[r'dry yeast', r'active dry', r'platinum', r'instant', r'^dry yeast$'], m_any=[r'packet|envelope|package'],
    note='1/4-oz (7 g) envelope.'))
A(C('yeast-cake-small', 'Fresh yeast (0.6 oz cake)', 'leavener', [r'yeast'], any=[r'fresh|compressed|cake'],
    m_any=[r'0\.6'], note='Compressed yeast cake, 0.6 oz.'))
A(C('yeast-cake-large', 'Fresh yeast (2 oz cake)', 'leavener', [r'yeast'], any=[r'fresh|cake'], m_any=[r'2[- ]?oz'],
    note='Compressed yeast cake, 2 oz.'))
A(C('gelatin-envelope', 'Gelatin (1 envelope, unflavored)', 'other', [r'gelatin'], none=[r'dessert', r'dry mix'],
    m_any=[r'packet|envelope'], note='Unflavored gelatin envelope (~7 g, ~2-1/4 tsp). USDA "1 package (1 oz)" is a multi-envelope box, excluded.'))
A(C('can-pumpkin', 'Pumpkin purée (1 15-oz can)', 'vegetable', [r'pumpkin'], m_any=[r'can'], none=[r'pie', DISH],
    note='Net weight of a 15-oz can.'))
A(C('can-condensed-milk', 'Sweetened condensed milk (1 14-oz can)', 'dairy', [r'condensed', r'milk'], none=[r'soup'], m_any=[r'can'],
    note='Net weight of a 14-oz can.'))
A(C('can-evaporated-milk', 'Evaporated milk (1 12-oz can)', 'dairy', [r'evaporated'], none=[r'coconut'], m_any=[r'can'],
    note='USDA SR "1 can (13 oz)" is labelled 13 oz by weight = 12 fl oz can.'))
A(C('cream-cheese-package-3oz', 'Cream cheese (1 small 3-oz package)', 'cheese', [r'^cream cheese|^cheese, cream$'],
    m_any=[r'3 oz'], note='Small 3-oz package. No source gives the standard 8-oz block (nominal 226.8 g).'))
A(C('chocolate-chips-bag', 'Chocolate chips (1 12-oz bag)', 'chocolate', [r'chips'], any=[r'semi-sweet|semisweet|special dark|milk chocolate|white|creme'],
    m_any=[r'bag'], none=[r'peanut butter', r'mini', r'tortilla', r'snacks'], note='Standard 12-oz (340 g) bag; Hershey milk chocolate bag is 11.5 oz.'))
A(C('baking-chocolate-square', 'Baking chocolate (1 square, 1 oz)', 'chocolate', [r'chocolate'],
    any=[r'baking chocolate', r'unsweetened chocolate'], none=[r'mexican', r'm&m'], m_any=[r'square'],
    note='Traditional 1-oz baking square (modern bars are 4 oz divided into 1/2-oz pieces).'))
A(C('graham-cracker-sheet', 'Graham cracker (1 full sheet)', 'other', [r'graham'], none=[r'chocolate|reduced fat|teddy|sandwich|lowfat'],
    m_any=[r'sheet|large rectangular|^1 cracker'], note='One full rectangular sheet (2 squares / 4 sections).'))
A(C('marshmallow-large', 'Marshmallow (1 large/regular)', 'candy', [r'^marshmallow|^candies, marshmallow'],
    none=[r'no added sugar', r'fluff', r'creme', r'cream'], m_any=[r'regular'],
    note='Standard US "large" marshmallow = USDA/AUSNUT "regular" (~7-8 g). AUSNUT "large" (15 g) is jumbo/campfire size, excluded.'))
A(C('raisin-box-1oz', 'Raisins (1 snack box, 1 oz)', 'fruit-dried', [r'raisin'], m_any=[r'box'], m_none=[r'miniature', r'1\.5'],
    note='1-oz snack box (Sun-Maid).'))
A(C('raisin-box-mini', 'Raisins (1 mini box, 0.5 oz)', 'fruit-dried', [r'^raisins'], m_any=[r'miniature box']))
A(C('raisin-box-1-5oz', 'Raisins (1 small box, 1.5 oz)', 'fruit-dried', [r'^raisins'], m_any=[r'small box \(1\.5']))
