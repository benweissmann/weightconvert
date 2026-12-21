// Samples labelled scenarios for synthetic natural-language data.
//
// Labels are decided here, in code: ingredient, quantity, unit, and for
// self-corrections the discarded "draft" value. Language models only write a
// sentence that should resolve to the label (see docs/NL_DATA.md), and grams
// always come from data/ingredients.json.
//
//   node scripts/nl/scenarios.mjs --n 500 --seed 1 --out data/nl/scenarios-pilot.jsonl
//
// Every scenario carries a `split`:
//   test  — held out: either its persona is a test-only persona, or its
//           (ingredient, phenomenon) pair hashes into the test bucket.
//   train — everything else (later divided into model-train and router-calibration).
import { writeFileSync } from 'fs';
import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { ingredients, byName, aliases } from './label.mjs';

const args = process.argv.slice(2);
const arg = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const N = +arg('--n', 500);
const SEED = +arg('--seed', 1);
const OUT = arg('--out', 'data/nl/scenarios.jsonl');
const ID_PREFIX = arg('--prefix', `s${SEED}`);

// ─── Deterministic RNG ───────────────────────────────────────────────────────
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rand = mulberry32(SEED);
const pick = arr => arr[Math.floor(rand() * arr.length)];
const weighted = pairs => { const tot = pairs.reduce((s, [, w]) => s + w, 0); let r = rand() * tot;
  for (const [v, w] of pairs) { if ((r -= w) <= 0) return v; } return pairs[pairs.length - 1][0]; };
const hashFrac = s => parseInt(createHash('sha256').update(s).digest('hex').slice(0, 8), 16) / 0xffffffff;

// ─── Vocabulary ──────────────────────────────────────────────────────────────

// Personas. The last two never appear in training (persona hold-out).
const TRAIN_PERSONAS = [
  'a hurried home baker talking to their phone with flour on their hands',
  'someone reading a recipe aloud, word for word, then rephrasing it',
  'a non-native English speaker with simple, slightly unusual phrasing',
  'a chatty person who wraps the amount in a full sentence',
  'a terse person who says the bare minimum',
  'a parent baking with kids, distracted and interrupting themselves',
];
const TEST_PERSONAS = [
  'a professional pastry chef using kitchen shorthand',
  'an elderly baker converting a handwritten family recipe card',
];

// Phenomena (tags). Weights favour the voice failures we care about.
const PHENOMENA = [
  ['clean', 1], ['typo', 1], ['filler', 2], ['self-correction', 4], ['compound-quantity', 2],
  ['conversational', 2], ['reorder', 1], ['spoken-number', 2], ['modifier', 1],
];
const CORRECTION_KINDS = [['ingredient', 3], ['quantity', 2], ['unit', 2]];

// Quantities people actually say.
const VOLUME_QTYS = [[0.25, 3], [1 / 3, 2], [0.5, 4], [2 / 3, 2], [0.75, 3], [1, 6], [1.25, 1], [1.5, 3], [1.75, 1], [2, 4], [2.5, 2], [3, 2], [4, 1]];
const SPOON_QTYS = [[0.125, 1], [0.25, 3], [0.5, 4], [0.75, 2], [1, 6], [1.5, 2], [2, 4], [3, 3], [4, 1]];
const TBSP_QTYS = [[0.5, 2], [1, 6], [1.5, 2], [2, 5], [3, 3], [4, 2], [6, 1]];
const SMALL_CUP_QTYS = [[0.25, 3], [1 / 3, 1], [0.5, 2]];
const MASS_G = [[5, 1], [10, 1], [15, 1], [25, 2], [50, 2], [100, 3], [125, 1], [150, 2], [200, 2], [250, 2], [300, 1], [500, 2], [1000, 1]];
const MASS_OZ = [[1, 2], [2, 2], [3, 1], [4, 2], [6, 1], [8, 2], [12, 1], [16, 1]];
const COUNT = [[1, 3], [2, 4], [3, 3], [4, 2], [6, 1]];

const SPOON_LIKELY = /(salt|soda|powder|yeast|extract|vanilla|spice|cinnamon|nutmeg|ginger|pepper|seeds|zest|espresso|cocoa|cornstarch|starch|gelatin|cream of tartar|flavor|oil|juice|syrup|honey|herb|chives|parsley|garlic)/i;

// Foods NOT in the database, for abstain examples. Checked against names and aliases below.
const OUT_OF_DB = ['saffron threads', 'truffle oil', 'kimchi', 'tahini paste', 'miso', 'gochujang', 'fish sauce', 'sriracha',
  'ketchup', 'mayonnaise', 'mustard', 'soy sauce', 'pickle relish', 'salsa', 'hummus', 'pesto', 'ghee', 'tofu', 'tempeh',
  'quail eggs', 'duck fat', 'bone broth', 'chicken stock', 'beef stock', 'red wine', 'beer', 'rum', 'bourbon', 'kombucha',
  'oat milk', 'almond milk', 'protein powder', 'collagen powder', 'xanthan gum', 'agar agar', 'pomegranate seeds',
  'dragon fruit', 'lychee', 'jackfruit', 'cotija cheese', 'feta cheese', 'blue cheese', 'paneer', 'ricotta salata',
  'sumac', "za'atar", 'harissa', 'curry paste', 'nutritional yeast', 'chia pudding', 'potato chips', 'pretzels'];
const NONSENSE = ['unobtanium', 'love', 'happiness', 'pixie dust', 'moonbeams', 'sunshine'];

const nameIndex = new Set(ingredients.map(i => i.name.toLowerCase()));
const aliasIndex = new Set(Object.keys(aliases));
const OOD = OUT_OF_DB.filter(f => !nameIndex.has(f) && !aliasIndex.has(f) && !aliasIndex.has(f.replace(/s$/, '')));

// Confusable distractors for ingredient corrections: share a word with the target.
const WORDS = new Map(ingredients.map(i => [i.name, new Set(i.name.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(w => w.length > 3))]));
function confusable(target) {
  const tw = WORDS.get(target);
  const cands = ingredients.filter(i => i.name !== target && [...WORDS.get(i.name)].some(w => tw.has(w)));
  return cands.length ? pick(cands).name : null;
}

// Ingredient weights: everything appears, staples appear more.
const STAPLE = /^(All-Purpose Flour|Sugar \(granulated white\)|Brown sugar|Butter|Salt \(table\)|Milk \(fresh\)|Baking soda|Baking powder|Vanilla Extract|Honey|Water|Vegetable oil|Cocoa|Chocolate Chips|Oats|Confectioners|Egg \(fresh\)|Artisan Bread Flour|Whole Wheat Flour|Cream \(heavy|Sour cream|Cream cheese|Yeast \(instant\)|Cornstarch|Molasses|Peanut butter|Raisins|Walnuts|Pecans|Olive oil)/;
// --only <file>: one ingredient name per line, e.g. rows added to the database
// after the encoder was trained (confusable corrections still use the whole list).
const ONLY = arg('--only', null);
const onlySet = ONLY ? new Set(readFileSync(ONLY, 'utf8').split('\n').map(s => s.trim()).filter(Boolean)) : null;
const ING_WEIGHTS = ingredients.filter(i => !onlySet || onlySet.has(i.name)).map(i => [i.name, STAPLE.test(i.name) ? 6 : 1]);

// Realistic amounts: units follow how King Arthur lists the ingredient, and
// weights stay within a plausible range of one reference portion.
function refKind(ing) {
  if (ing.perItem) return 'count';
  if (/tablespoon|teaspoon/.test(ing.volume)) return 'spoon';
  return 'cup';
}
function unitFor(ing) {
  const kind = refKind(ing);
  if (kind === 'count') return weighted([[null, 8], ['gram', 1]]);
  const spoon = kind === 'spoon' || SPOON_LIKELY.test(ing.name);
  return weighted([
    ['cup', spoon ? 0.5 : 8], ['tablespoon', spoon ? 5 : 1.5], ['teaspoon', spoon ? 5 : 0],
    ['gram', 2], ['ounce', 1], ['stick', /^Butter$/.test(ing.name) ? 4 : 0], ['pound', spoon ? 0 : 0.3],
    ['milliliter', /(milk|water|juice|oil|cream|syrup|extract)/i.test(ing.name) ? 1 : 0], ['fluid_ounce', /(milk|water|juice|cream)/i.test(ing.name) ? 0.5 : 0],
  ].filter(([, w]) => w > 0));
}
// grams of one cup (or one listed portion) of the ingredient
const cupGrams = ing => (ing.gPerMl ? ing.gPerMl * 236.588 : ing.grams);
const roundNice = g => (g < 20 ? Math.max(1, Math.round(g)) : g < 100 ? Math.round(g / 5) * 5 : g < 500 ? Math.round(g / 25) * 25 : Math.round(g / 50) * 50);
function qtyFor(unit, ing) {
  switch (unit) {
    case 'cup': return weighted(ing && refKind(ing) === 'spoon' ? SMALL_CUP_QTYS : VOLUME_QTYS);
    case 'tablespoon': return weighted(TBSP_QTYS);
    case 'teaspoon': return weighted(SPOON_QTYS);
    case 'gram': { // 1 tsp to 4 cups worth, rounded the way people say it
      const ref = ing ? cupGrams(ing) : 120;
      const portion = refKind(ing ?? {}) === 'spoon' ? ref / 16 : ref;
      return roundNice(portion * weighted([[0.1, 1], [0.25, 2], [0.5, 3], [1, 3], [2, 2], [3, 1]]));
    }
    case 'milliliter': return weighted([[5, 1], [15, 1], [30, 1], [60, 1], [100, 2], [125, 1], [250, 2], [500, 1]]);
    case 'ounce': {
      const oz = (ing ? cupGrams(ing) / (refKind(ing) === 'spoon' ? 8 : 1) : 120) / 28.35;
      return Math.max(0.5, Math.round(oz * weighted([[0.25, 1], [0.5, 2], [1, 2], [2, 1]]) * 2) / 2);
    }
    case 'fluid_ounce': return weighted([[1, 1], [2, 2], [4, 2], [8, 2], [16, 1]]);
    case 'stick': return weighted([[0.5, 2], [1, 4], [2, 2]]);
    case 'pound': return weighted([[0.5, 1], [1, 3], [2, 1]]);
    default: return weighted(COUNT);
  }
}
// Amounts that people actually say as compounds ("a cup and a half", "a cup plus two tablespoons").
const COMPOUND_QTYS = { cup: [[1.5, 4], [1.25, 2], [1.75, 2], [2.5, 2], [1.125, 2], [0.625, 1], [2.25, 1]], tablespoon: [[1.5, 3], [2.5, 1]], pound: [[1.5, 1]], ounce: [[1.5, 1], [2.5, 1]], stick: [[1.5, 1]] };
const OTHER_UNIT = { tablespoon: 'teaspoon', teaspoon: 'tablespoon', cup: 'tablespoon' };

// ─── Sample ──────────────────────────────────────────────────────────────────
const out = [];
for (let k = 0; k < N; k++) {
  const id = `${ID_PREFIX}-${k}`;
  const testPersona = rand() < 0.08;
  const persona = testPersona ? pick(TEST_PERSONAS) : pick(TRAIN_PERSONAS);

  // ~6% abstain scenarios
  if (rand() < 0.06) {
    const nonsense = rand() < 0.25;
    const food = nonsense ? pick(NONSENSE) : pick(OOD);
    const unit = pick(['cup', 'tablespoon', 'teaspoon', 'gram']);
    out.push({ id, kind: 'out-of-db', label: { ingredient: null, quantity: null, unit: null }, say: { food, quantity: qtyFor(unit), unit },
      phenomena: ['out-of-db'], persona, split: testPersona || hashFrac(`ood|${food}`) < 0.15 ? 'test' : 'train' });
    continue;
  }

  const ingName = weighted(ING_WEIGHTS);
  const ing = byName.get(ingName);
  const unit = unitFor(ing);
  let quantity = qtyFor(unit, ing);
  const phenomena = [weighted(PHENOMENA)];
  if (rand() < 0.3) { const p2 = weighted(PHENOMENA); if (!phenomena.includes(p2)) phenomena.push(p2); }
  if (phenomena.length > 1 && phenomena.includes('clean')) phenomena.splice(phenomena.indexOf('clean'), 1);
  if (phenomena.includes('compound-quantity')) {
    if (COMPOUND_QTYS[unit]) quantity = weighted(COMPOUND_QTYS[unit]);
    else phenomena.splice(phenomena.indexOf('compound-quantity'), 1, 'spoken-number');
  }

  const sc = { id, kind: 'labelled', label: { ingredient: ingName, quantity, unit }, phenomena, persona };
  if (phenomena.includes('self-correction')) {
    let kind = weighted(CORRECTION_KINDS);
    const distractor = kind === 'ingredient' && unit ? confusable(ingName) : null;
    if (kind === 'ingredient' && !distractor) kind = 'quantity';
    if (kind === 'unit' && !(unit && OTHER_UNIT[unit] && !(unit === 'cup' && quantity > 0.5))) kind = 'quantity';
    if (kind === 'ingredient') sc.correction = { kind, discarded: distractor };
    else if (kind === 'quantity') { let q, tries = 0; do { q = qtyFor(unit, ing); } while ((q === quantity || q > quantity * 4 || q < quantity / 4) && ++tries < 50); sc.correction = { kind, discarded: q === quantity ? quantity * 2 : q }; }
    else sc.correction = { kind, discarded: OTHER_UNIT[unit] };
  }
  // Hold-out: test persona, or the (ingredient, main phenomenon) pair hashes into the test bucket.
  sc.split = testPersona || hashFrac(`${ingName}|${phenomena[0]}`) < 0.08 ? 'test' : 'train';
  out.push(sc);
}

writeFileSync(OUT, out.map(o => JSON.stringify(o)).join('\n') + '\n');
const c = (f) => out.filter(f).length;
console.log(`wrote ${out.length} scenarios to ${OUT}: ${c(s => s.split === 'test')} test, ${c(s => s.kind === 'out-of-db')} out-of-db, ${c(s => s.correction)} corrections`);
