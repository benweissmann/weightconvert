// Fixture tests for the deterministic parser (src/pipeline-a.js + src/extract.js).
//
//   node tests/parser-fixtures.mjs          exits 1 when any case fails
//
// Every case states what a person would want, not what the parser happens to do:
//   { in, ing, qty, unit, grams }   an answer must be SHOWN (grams != null && confidence >= 0.15) and match
//   { in, abstain: true }           nothing may be shown
//   { in, …, maxConf }              the confidence must not exceed maxConf (for readings that are a guess)
//   { in, …, minConf }              the confidence must reach minConf
//   { in, either: [a, b] }          any one of the alternatives is acceptable (each in the forms above)
// Cases come from the adversarial review of PR 4 (inputs written by hand, not taken from any dataset) and
// from what that review found to work. The last section runs every alias and every canonical name through
// "100 g <name>" and compares with the original parser.
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { parse } from '../src/pipeline-a.js';
import { parseLegacy, loadLegacyData } from '../scripts/legacy/parse-legacy.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = p => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const ingredients = json('data/ingredients.json');
const units = json('data/units.json');
const aliases = json('data/aliases.json');
loadLegacyData(ingredients, units, aliases);     // also loads the data for parse()

const SHOW = 0.15;
const UNSURE = 0.5;       // "shown, but not with confidence": must stay below this

const FLOUR = 'All-Purpose Flour';
const SUGAR = 'Sugar (granulated white)';
const MILK = 'Milk (fresh)';
const EGG = 'Egg (fresh)';
const ITALIAN = 'Italian-Style Flour';
const CREAM_CHEESE = 'Cream cheese';

const CASES = [
  // ── 1. A unit named as the conversion target is not the amount ──
  { in: '2 cups of flour, sorry, in grams', ing: FLOUR, qty: 2, unit: 'cup', grams: 240 },
  { in: '1 cup of milk, wait, how much is that in grams', ing: MILK, qty: 1, unit: 'cup', grams: 227 },
  { in: '1 cup sugar... in ounces?', ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },
  { in: '2 cups of flour, actually how many ounces is that', ing: FLOUR, qty: 2, unit: 'cup', grams: 240 },
  { in: '1 cup sugar -- grams', ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },
  { in: 'cups to grams flour', abstain: true },
  { in: 'how many grams is two cups of sugar', ing: SUGAR, qty: 2, unit: 'cup', grams: 396 },
  { in: "what's 3 tbsp of butter in grams", ing: 'Butter', qty: 3, unit: 'tablespoon', grams: 42.4 },
  { in: 'convert 2 cups of milk to ml', ing: MILK, qty: 2, unit: 'cup', grams: 454 },
  { in: 'how many cups is 200 grams of flour', ing: FLOUR, qty: 200, unit: 'gram', grams: 200 },
  // a real unit correction still works, without full confidence
  { in: 'three tablespoons, sorry, teaspoons of salt', ing: 'Salt (table)', qty: 3, unit: 'teaspoon', grams: 18, maxConf: 0.85 },
  // …but a swap to another kind of unit is either a correction or the target: do not guess
  { in: '1 cup sugar, no, grams', either: [{ abstain: true }, { ing: SUGAR, grams: 198 }] },

  // ── 2. A spelling guess never displaces a properly spelt ingredient ──
  { in: '2 cups flour, no wait dear, 3 cups', ing: FLOUR, qty: 3, unit: 'cup', grams: 360 },
  { in: '1 cup milk, no mate, 2 cups', ing: MILK, qty: 2, unit: 'cup', grams: 454 },
  { in: '2 cups of flour, not now honey, 3 cups', ing: FLOUR, qty: 3, unit: 'cup', grams: 360 },

  // ── 4. A literal alias wins ──
  { in: '2 cups gram flour', ing: 'Chickpea flour', qty: 2, unit: 'cup', grams: 170 },
  { in: '100 gram flour', ing: FLOUR, qty: 100, unit: 'gram', grams: 100 },
  { in: '1 cup 00 flour', ing: ITALIAN, grams: 106 },
  { in: '1 cup tipo 00 flour', ing: ITALIAN, grams: 106 },
  { in: '1 cup double zero flour', ing: ITALIAN, grams: 106 },
  { in: '3 cups of 1:1 flour', ing: 'Gluten-Free Measure for Measure Flour', qty: 3, grams: 360 },
  { in: '1 cup gf 1:1 flour', ing: 'Gluten-Free Measure for Measure Flour', grams: 120 },
  { in: 'i need 1 cup of gf 1:1 flour please', ing: 'Gluten-Free Measure for Measure Flour', grams: 120 },
  { in: '1 cup extra fine flour', ing: ITALIAN, grams: 106 },
  { in: '1 cup multi-grain blend', ing: 'Six-Grain Blend', grams: 128 },
  { in: '1 cup high protein flour', ing: 'High-Gluten Flour', grams: 120 },
  { in: 'high protein flour, 1 cup', ing: 'High-Gluten Flour', grams: 120 },
  { in: '1 cup gluten-free starter', ing: 'Gluten-Free sourdough starter (made with Gluten-Free Measure for Measure Flour)', grams: 234 },
  { in: '1 cup no-calorie sweetener', ing: 'Sugar substitute (Splenda)', grams: 25 },
  { in: '1/2 cup (1 stick) butter, plus 2 tablespoons', ing: 'Butter', grams: 141.2 },
  { in: '1 dozen eggs', ing: EGG, qty: 12, unit: null, grams: 600 },
  { in: '2 dozen eggs', ing: EGG, qty: 24, unit: null, grams: 1200 },
  { in: '1 1/2 dozen eggs', ing: EGG, qty: 18, unit: null, grams: 900 },
  { in: 'a dozen eggs', ing: EGG, qty: 12, unit: null, grams: 600 },

  // ── 5. Numbers ──
  { in: '2,5 cups flour', ing: FLOUR, qty: 2.5, unit: 'cup', grams: 300 },
  { in: '1,5 kg flour', ing: FLOUR, qty: 1.5, unit: 'kilogram', grams: 1500 },
  { in: '1,000 g flour', ing: FLOUR, qty: 1000, unit: 'gram', grams: 1000 },
  { in: '1 500 g flour', either: [{ abstain: true }, { ing: FLOUR, grams: 1500 }] },
  { in: 'point five cups of sugar', ing: SUGAR, qty: 0.5, unit: 'cup', grams: 99 },
  { in: 'two point oh five cups milk', ing: MILK, qty: 2.05, unit: 'cup', grams: 465.4 },
  { in: 'one oh five grams of flour', ing: FLOUR, qty: 105, unit: 'gram', grams: 105 },
  { in: 'oh, two cups of flour', ing: FLOUR, qty: 2, unit: 'cup', grams: 240 },
  { in: 'a dozen and a half eggs', ing: EGG, qty: 18, unit: null, grams: 900 },
  { in: 'a cup of flour minus two tablespoons', ing: FLOUR, unit: 'cup', grams: 105 },
  { in: '1 cup plus 2 oz flour', either: [{ abstain: true }, { ing: FLOUR, grams: 176.7 }] },
  { in: '1 cup 2 oz flour', either: [{ abstain: true }, { ing: FLOUR, grams: 176.7 }] },
  { in: 'two 8 ounce packages of cream cheese', either: [{ abstain: true }, { ing: CREAM_CHEESE, grams: 453.6, maxConf: 0.85 }] },
  { in: '2 8-oz packages cream cheese', either: [{ abstain: true }, { ing: CREAM_CHEESE, grams: 453.6, maxConf: 0.85 }] },
  { in: '2 8 oz cream cheese', either: [{ abstain: true }, { ing: CREAM_CHEESE, grams: 453.6 }] },
  { in: 'half of 2 cups flour', either: [{ abstain: true }, { ing: FLOUR, grams: 120 }] },
  { in: '2 x 1 cup flour', either: [{ abstain: true }, { ing: FLOUR, grams: 240 }] },
  { in: 'double 1 cup flour', either: [{ abstain: true }, { ing: FLOUR, grams: 240 }] },
  { in: '1 cup flour, doubled', either: [{ abstain: true }, { ing: FLOUR, grams: 240 }] },
  { in: '3 cups flour times two', either: [{ abstain: true }, { ing: FLOUR, grams: 720 }] },
  { in: 'half the recipe: 2 cups flour', either: [{ abstain: true }, { ing: FLOUR, grams: 120 }] },
  { in: 'a few cups of flour', abstain: true },
  { in: 'several tablespoons of sugar', abstain: true },
  { in: '1e3 cups flour', abstain: true },
  { in: '1/3/4 cup flour', abstain: true },
  { in: '-2 cups flour', abstain: true },
  { in: '0 cups flour', abstain: true },
  { in: `${'1'.repeat(111)} cups flour`, abstain: true },
  { in: '99999 kg flour', abstain: true },
  { in: '２ cups flour', either: [{ abstain: true }, { ing: FLOUR, qty: 2, grams: 240 }] },
  { in: '𝟚 cups flour', either: [{ abstain: true }, { ing: FLOUR, qty: 2, grams: 240 }] },
  { in: '٢ cups flour', either: [{ abstain: true }, { ing: FLOUR, qty: 2, grams: 240 }] },
  // ranges are read the same way however they are written, and never with full confidence
  { in: '2 to 3 cups flour', ing: FLOUR, qty: 2.5, grams: 300, maxConf: 0.85 },
  { in: 'two or three cups flour', ing: FLOUR, qty: 2.5, grams: 300, maxConf: 0.85 },
  { in: '1 1/2 to 2 cups flour', ing: FLOUR, qty: 1.75, grams: 210, maxConf: 0.85 },
  { in: '2-3 tbsp honey', ing: 'Honey', qty: 2.5, grams: 52.5, maxConf: 0.85 },
  { in: 'between 2 and 3 cups of flour', either: [{ abstain: true }, { ing: FLOUR, qty: 2.5, grams: 300, maxConf: 0.85 }] },
  // a second amount that nothing explains
  { in: '2 cups flour 3 cups', either: [{ abstain: true }, { ing: FLOUR, maxConf: UNSURE }] },
  { in: 'flour 2 3 cups', abstain: true },

  // ── 6. Homophones are ordinary words unless they open a clause ──
  { in: 'the recipe should have a cup of sugar', ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },
  { in: 'does it have a cup of sugar', ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },
  { in: "she'd have a cup of sugar", ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },
  { in: 'i went to the store for cups and flour', abstain: true },
  { in: 'she ate ounces of chocolate', abstain: true },
  { in: 'for tablespoons of butter', either: [{ abstain: true }, { ing: 'Butter', qty: 4, grams: 56.5, maxConf: UNSURE }] },
  { in: 'too cups of sugar', either: [{ abstain: true }, { ing: SUGAR, qty: 2, grams: 396, maxConf: UNSURE }] },

  // ── 7. Object.prototype keys are not number or unit words ──
  { in: 'constructor cups of flour', abstain: true },
  { in: 'one and constructor cups flour', abstain: true },
  { in: 'a constructor cup of flour', either: [{ abstain: true }, { ing: FLOUR, qty: 1, grams: 120 }] },
  { in: '2 toString flour', abstain: true },
  { in: '2 cups __proto__', abstain: true },
  { in: '2 cups constructor', abstain: true },

  // ── 9. Abstain rather than answer for something else ──
  { in: '2 tbsp cream of tartar', abstain: true },
  { in: '1 cup no-sugar-added applesauce', abstain: true },
  { in: '1 cup milk and honey', abstain: true },
  { in: '2 cups flour or sugar', abstain: true },
  { in: 'a cup each of flour and sugar', abstain: true },
  { in: '300g flour + 200g water', abstain: true },
  { in: '60 g love', abstain: true },
  { in: '2 cups apple juice', abstain: true },
  { in: '1 stick of cinnamon', abstain: true },
  { in: '1 tbsp vinegar', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 cup of batter', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 cup of milk, the oat kind', abstain: true },
  { in: '1 cup flour, change it to sugar', ing: SUGAR, qty: 1, unit: 'cup', grams: 198, maxConf: 0.85 },
  { in: '1 cup flour, on second thought sugar', either: [{ abstain: true }, { ing: SUGAR, grams: 198 }, { maxConf: UNSURE }] },
  { in: "don't use 1 cup of flour, use 2", ing: FLOUR, qty: 2, unit: 'cup', grams: 240 },
  { in: '1 cup of milk, no sugar', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: 'no flour, just 1 cup of sugar', ing: SUGAR, qty: 1, unit: 'cup', grams: 198 },

  // ── 10. Do not abstain needlessly ──
  { in: 'i said 2 cups of milk not 3', ing: MILK, qty: 2, unit: 'cup', grams: 454 },
  { in: '1 1/2 cups of maple sirip', ing: 'Maple syrup', qty: 1.5, unit: 'cup', grams: 468 },
  { in: 'about 3 tsp of room temerature butter', ing: 'Butter', qty: 3, unit: 'teaspoon', grams: 14.1 },
  { in: '14 oz can pumpkin', ing: 'Pumpkin purée', qty: 14, unit: 'ounce', grams: 396.9 },
  { in: '1 (14-oz) can sweetened condensed milk', ing: 'Sweetened condensed milk', grams: 396.9 },
  { in: '175 g/6 oz butter', ing: 'Butter', grams: 175 },
  { in: '1 cup olive oi', ing: 'Olive oil', qty: 1, unit: 'cup' },

  // ── 12. Long input is bounded ──
  { in: `2 cups flour ${'and then some more words '.repeat(400)}`, either: [{ abstain: true }, { ing: FLOUR, maxConf: UNSURE }] },
  { in: 'one thousand '.repeat(20000), abstain: true },

  // ── What the review found working ──
  { in: '2 fl oz milk', ing: MILK, qty: 2, unit: 'fluid_ounce', grams: 56.8 },
  { in: '2 oz milk', ing: MILK, qty: 2, unit: 'ounce', grams: 56.7 },
  { in: '1 T butter', ing: 'Butter', qty: 1, unit: 'tablespoon', grams: 14.1 },
  { in: '1 t salt', ing: 'Salt (table)', qty: 1, unit: 'teaspoon', grams: 6 },
  { in: '2 lb flour', ing: FLOUR, qty: 2, unit: 'pound', grams: 907.2 },
  { in: '2# butter', ing: 'Butter', qty: 2, unit: 'pound', grams: 907.2 },
  { in: '2T+1t honey', ing: 'Honey', unit: 'tablespoon', grams: 49 },
  { in: '1c+2T flour', ing: FLOUR, unit: 'cup', grams: 135 },
  { in: '1 lb 8 oz flour', ing: FLOUR, qty: 1.5, unit: 'pound', grams: 680.4 },
  { in: '1 cup plus 2 tbsp flour', ing: FLOUR, qty: 1.125, unit: 'cup', grams: 135 },
  { in: '3 cups 2 tablespoons 1 teaspoon flour', ing: FLOUR, unit: 'cup', grams: 377.5 },
  { in: '1 cup less 2 tbsp flour', ing: FLOUR, unit: 'cup', grams: 105 },
  { in: '1 cup + 1 cup + 1 cup flour', ing: FLOUR, qty: 3, unit: 'cup', grams: 360 },
  { in: '1 cup (2 sticks) butter', ing: 'Butter', qty: 1, unit: 'cup', grams: 226 },
  { in: '12 oz. (about 2 cups) chocolate chips', ing: 'Chocolate Chips', qty: 12, unit: 'ounce', grams: 340.2 },
  { in: '8 oz or 1 cup butter', ing: 'Butter', qty: 8, unit: 'ounce', grams: 226.8 },
  { in: 'two hundred and fifty grams of flour', ing: FLOUR, qty: 250, unit: 'gram', grams: 250 },
  { in: 'one twenty five grams of flour', ing: FLOUR, qty: 125, unit: 'gram', grams: 125 },
  { in: 'twelve hundred grams of flour', ing: FLOUR, qty: 1200, unit: 'gram', grams: 1200 },
  { in: 'two thousand five hundred grams of flour', ing: FLOUR, qty: 2500, unit: 'gram', grams: 2500 },
  { in: 'five eighths of a cup of sugar', ing: SUGAR, qty: 0.625, unit: 'cup', grams: 123.8 },
  { in: 'not two cups, three cups of flour', ing: FLOUR, qty: 3, unit: 'cup', grams: 360 },
  { in: 'two cups, not three, of flour', ing: FLOUR, qty: 2, unit: 'cup', grams: 240 },
  { in: 'a cup and a half of milk, no make it two cups', ing: MILK, qty: 2, unit: 'cup', grams: 454 },
  { in: '1 cup almond milk', abstain: true },
  { in: '1 cup oat milk', abstain: true },
  { in: '1 tbsp soy sauce', abstain: true },
  { in: '1 tbsp rice vinegar', abstain: true },
  { in: '1 cup butter beans', abstain: true },
  { in: '1 tsp almond extract', abstain: true },
  { in: '1 cup motor oil', abstain: true },
  { in: '2 cups flour and 1 cup sugar', abstain: true },
  { in: '2 cups flour, 1 tsp salt, 3 eggs', abstain: true },
  { in: 'set a timer for 10 minutes', abstain: true },
  { in: 'preheat oven to 350', abstain: true },
  { in: 'hello', abstain: true },
  { in: '', abstain: true },
  { in: null, abstain: true },
  { in: 42, abstain: true },
  { in: {}, abstain: true },
  { in: '2 eggs', ing: EGG, qty: 2, unit: null, grams: 100 },
  { in: '3 egg yolks', ing: 'Egg yolk (fresh)', qty: 3, unit: null, grams: 42 },
  { in: '2 egg whites', ing: 'Egg white (fresh)', qty: 2, unit: null, grams: 65 },
  { in: 'half a dozen eggs', ing: EGG, qty: 6, unit: null, grams: 300 },
  { in: 'two dozen eggs', ing: EGG, qty: 24, unit: null, grams: 1200 },
  { in: '3 pieces of egg', ing: EGG, qty: 3, unit: null, grams: 150 },
  { in: '2 each eggs', ing: EGG, qty: 2, unit: null, grams: 100 },
  // plain typed lines are clean: full confidence, no rewrite steps
  { in: '2 cups flour', ing: FLOUR, qty: 2, unit: 'cup', grams: 240, minConf: 0.9, steps: 0 },
  { in: '1/2 c sugar', ing: SUGAR, qty: 0.5, unit: 'cup', grams: 99, minConf: 0.9, steps: 0 },
  { in: '1½ cups flour', ing: FLOUR, qty: 1.5, unit: 'cup', grams: 180, minConf: 0.9 },
  { in: 'cup of flour', ing: FLOUR, qty: 1, unit: 'cup', grams: 120, maxConf: 0.85 },
  { in: 'um, two cups of flour', ing: FLOUR, qty: 2, unit: 'cup', grams: 240, minSteps: 1 },
  // Foods that look like a database entry but are not: decline rather than show the lookalike.
  { in: '2 cups frozen peas', abstain: true },
  { in: '1 cup of batter', abstain: true },
  { in: '1 cup vegetable stock', abstain: true },
  { in: '1 cup chicken broth', abstain: true },
  { in: '1 tsp ground cinnamon', abstain: true },
  { in: '1 tsp ground ginger', abstain: true },
  { in: 'so like 1 tsp of ground ginger', abstain: true },
  { in: '100 g ground ginger', grams: 100 },
  { in: 'um 125 milliliters of whole milk i guess', ing: 'Milk (fresh)', grams: 119.9 },
  { in: '1 cup buttermlk', ing: 'Buttermilk', grams: 227, maxConf: 0.5 },
  { in: 'two 14 ounce cans of pumpkin', grams: 793.8, maxConf: 0.85 },
  { in: '0,5 l milk', ing: 'Milk (fresh)', qty: 0.5, unit: 'liter' },
  { in: 'point seven five cups sugar', qty: 0.75, unit: 'cup', grams: 148.5 },
];

// ─── Runner ──────────────────────────────────────────────────────────────────

const near = (a, b) => (a == null || b == null ? a === b : Math.abs(a - b) <= Math.max(Math.abs(b) * 0.02, 0.011));

function check(r, want) {
  const shown = r.grams != null && r.confidence >= SHOW;
  const problems = [];
  if (want.abstain) {
    if (shown) problems.push(`expected no answer, got ${r.grams} g of ${r.ingredient} at ${r.confidence}`);
    if (!shown && !r.abstain) problems.push('hidden but abstain is not set');
    return problems;
  }
  const slots = 'ing' in want || 'qty' in want || 'unit' in want || 'grams' in want;
  if (slots && !shown) problems.push(`expected an answer, got none (${r.abstain}, confidence ${r.confidence})`);
  if (shown && r.abstain) problems.push('shown but abstain is set');
  if (shown && !Number.isFinite(r.grams)) problems.push(`grams is ${r.grams}`);
  if ('ing' in want && r.ingredient !== want.ing) problems.push(`ingredient ${r.ingredient}, expected ${want.ing}`);
  if ('qty' in want && !near(r.quantity, want.qty)) problems.push(`quantity ${r.quantity}, expected ${want.qty}`);
  if ('unit' in want && r.unit !== want.unit) problems.push(`unit ${r.unit}, expected ${want.unit}`);
  if ('grams' in want && !near(r.grams, want.grams)) problems.push(`grams ${r.grams}, expected ${want.grams}`);
  if ('maxConf' in want && shown && r.confidence >= want.maxConf) problems.push(`confidence ${r.confidence}, expected below ${want.maxConf}`);
  if ('minConf' in want && r.confidence < want.minConf) problems.push(`confidence ${r.confidence}, expected at least ${want.minConf}`);
  if ('steps' in want && r.debug.normalizeSteps.length !== want.steps) problems.push(`normalizeSteps ${JSON.stringify(r.debug.normalizeSteps)}, expected ${want.steps} steps`);
  if ('minSteps' in want && r.debug.normalizeSteps.length < want.minSteps) problems.push(`normalizeSteps ${JSON.stringify(r.debug.normalizeSteps)}, expected at least ${want.minSteps}`);
  return problems;
}

let failed = 0;
const fail = (title, lines) => { failed++; console.log(`FAIL ${title}`); for (const l of lines) console.log(`       ${l}`); };

for (const c of CASES) {
  const label = typeof c.in === 'string' ? JSON.stringify(c.in.length > 90 ? `${c.in.slice(0, 60)}… (${c.in.length} chars)` : c.in) : String(c.in);
  let r; const t0 = performance.now();
  try { r = parse(c.in); } catch (e) { fail(label, [`threw ${e.message}`]); continue; }
  const ms = performance.now() - t0;
  // Shape every caller relies on.
  const shape = [];
  for (const k of ['quantity', 'unit', 'ingredient', 'grams', 'confidence', 'abstain', 'signals', 'debug']) if (!(k in r)) shape.push(`result has no ${k}`);
  if (!Array.isArray(r.debug?.normalizeSteps)) shape.push('debug.normalizeSteps is not an array');
  if (!(r.confidence >= 0 && r.confidence <= 1)) shape.push(`confidence ${r.confidence}`);
  if (ms > 250) shape.push(`took ${ms.toFixed(0)} ms`);
  const alternatives = c.either ?? [c];
  const results = alternatives.map(w => check(r, w));
  const best = results.find(p => p.length === 0) ? [] : results.reduce((a, b) => (b.length < a.length ? b : a));
  if (shape.length || best.length) fail(label, [...shape, ...best]);
}
const caseFailures = failed;
console.log(`${CASES.length - caseFailures}/${CASES.length} fixture cases pass`);

// ─── Every alias and every canonical name, typed as "100 g <name>" ───────────
// A literal alias or name must resolve to its target (aliases win over names), and the current parser must
// not do worse than the original one on any of them.
{
  const names = new Set(ingredients.map(i => i.name));
  const lower = new Map(Object.entries(aliases).map(([a, n]) => [a.toLowerCase(), n]));
  const list = [...Object.entries(aliases).filter(([, n]) => names.has(n)), ...ingredients.map(i => [i.name, i.name])];
  let ok = 0; let legacyOk = 0; const wrong = []; const regressions = [];
  for (const [text, name] of list) {
    const aliasTarget = lower.get(text.toLowerCase());
    const target = aliasTarget && names.has(aliasTarget) ? aliasTarget : name;
    const input = `100 g ${text}`;
    const a = parse(input); const b = parseLegacy(input);
    const good = r => r.grams != null && r.confidence >= SHOW && r.ingredient === target && near(r.grams, 100);
    if (good(a)) ok++; else wrong.push(`${input} → ${a.ingredient} (${a.abstain ?? `confidence ${a.confidence}`}), expected ${target}`);
    if (good(b)) { legacyOk++; if (!good(a)) regressions.push(input); }
    if (good(a) && a.confidence < 0.9) wrong.push(`${input} → confidence ${a.confidence}, expected at least 0.9 for a literal name`);
  }
  console.log(`alias round-trip: ${ok}/${list.length} resolve (original parser: ${legacyOk}), ${regressions.length} regressions`);
  if (wrong.length) fail('alias round-trip', [...wrong.slice(0, 20), wrong.length > 20 ? `… and ${wrong.length - 20} more` : ''].filter(Boolean));
}

if (failed) { console.log(`\n${failed} failure${failed === 1 ? '' : 's'}`); process.exit(1); }
console.log('all parser fixtures pass');
