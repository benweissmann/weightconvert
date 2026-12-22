// Fixture tests for the deterministic parser (src/pipeline-a.js + src/extract.js).
//
//   node tests/parser-fixtures.mjs          exits 1 when any case fails
//
// Every case states what a person would want, not what the parser happens to do:
//   { in, ing, qty, unit, grams }   an answer must be SHOWN (grams != null && confidence >= 0.15) and match
//   { in, abstain: true }           nothing may be shown
//   { in, …, maxConf }              the confidence must not exceed maxConf (for readings that are a guess)
//   { in, …, minConf }              the confidence must reach minConf
//   { in, …, gramsExact }           the grams must be exactly this value (rounding)
//   { in, either: [a, b] }          any one of the alternatives is acceptable (each in the forms above)
// An abstention must also sit at confidence 0.1 or below.
// Cases are written by hand, not taken from any dataset. The last section runs every alias and every
// canonical name through "100 g <name>".
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';
import { loadData, parse } from '../src/pipeline-a.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = p => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const ingredients = json('data/ingredients.json');
const units = json('data/units.json');
const aliases = json('data/aliases.json');
loadData(ingredients, units, aliases);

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

  // ═══ Second review (inputs written by hand by the reviewer, plus variants) ═══
  // ── R2-1. A list joined by "and" / "or" / a bare comma is not one compound ingredient ──
  { in: '1 cup milk or butter', abstain: true },
  { in: '1 cup butter or oil', abstain: true },
  { in: '1 cup flour or rice', abstain: true },
  { in: '1 cup olives and oil', abstain: true },
  { in: '1 cup rice, flour', abstain: true },
  { in: '2 tbsp sugar or honey', abstain: true },
  { in: '1 cup cream and cheese', abstain: true },
  { in: '1 cup oil, olives', abstain: true },
  { in: 'eggs, milk, 2 cups flour', abstain: true },
  { in: '1 cup walnuts or pecans', abstain: true },
  // …a literal alias may contain a conjunction, and a restatement or a descriptor after a comma is one name
  { in: '1 cup half and half', ing: 'Half-and-half', grams: 238.7 },
  { in: '1 cup sugar, brown sugar', ing: 'Brown sugar (dark or light, packed)', grams: 213 },
  { in: '1 cup pecans, diced', ing: 'Pecans (diced)', grams: 114 },
  { in: 'about 1 1/4 cups carrots, cooked and pureed', ing: 'Carrots (cooked and puréed)', grams: 320 },
  { in: 'sourdough starter, the gluten free bread flour one, 3/4 cup', ing: 'Gluten-Free sourdough starter (made with Gluten-Free Bread Flour)' },
  // a bare unknown word behind the comma completes the name or starts a list: never confident
  { in: '1 cup sugar, cinnamon', either: [{ abstain: true }, { maxConf: UNSURE }] },

  // ── R2-2. A number that counts something else is not the quantity of a later bare unit ──
  { in: '350 degrees, cup of flour', either: [{ abstain: true }, { ing: FLOUR, qty: 1, grams: 120, maxConf: 0.85 }] },
  { in: 'for 12 people, cup of milk', either: [{ abstain: true }, { ing: MILK, qty: 1, grams: 227, maxConf: 0.85 }] },
  { in: 'serves 6: cup of sugar', either: [{ abstain: true }, { ing: SUGAR, qty: 1, grams: 198, maxConf: 0.85 }] },
  { in: '1 imperial pint of milk', abstain: true },
  { in: 'bake at 400 degrees, tablespoon of butter', either: [{ abstain: true }, { qty: 1, grams: 14.1, maxConf: 0.85 }] },
  { in: '20 minutes, cup of rice', either: [{ abstain: true }, { qty: 1, grams: 198, maxConf: 0.85 }] },
  { in: '1 scant metric cup of milk', abstain: true },
  { in: '2 british tablespoons of sugar', abstain: true },
  { in: 'bake at 375 degrees for 25 minutes, 1 cup sugar', ing: SUGAR, qty: 1, grams: 198 },
  { in: '1 cup whole milk, warmed to 110°F', ing: MILK, grams: 227 },
  { in: 'a generous cup of milk', ing: MILK, qty: 1, grams: 227 },

  // ── R2-3. A container count or a leading fraction is never dropped ──
  { in: '2 packages cream cheese, 8 oz each', either: [{ abstain: true }, { ing: CREAM_CHEESE, grams: 453.6, maxConf: 0.85 }] },
  { in: '2 small 5 oz cans evaporated milk', either: [{ abstain: true }, { grams: 283.5, maxConf: 0.85 }] },
  { in: 'quarter of a 1 lb block of butter', either: [{ abstain: true }, { grams: 113.4 }] },
  { in: 'third of 3 cups sugar', either: [{ abstain: true }, { grams: 198 }] },
  { in: 'half of a half cup of sugar', either: [{ abstain: true }, { grams: 49.5 }] },
  { in: '4 4 oz sticks butter', either: [{ abstain: true }, { grams: 453.6, maxConf: 0.85 }] },
  { in: 'a third of 3 cups sugar', either: [{ abstain: true }, { grams: 198 }] },
  { in: '3 jars honey, 12 ounces apiece', either: [{ abstain: true }, { grams: 1020.6, maxConf: 0.85 }] },
  { in: '2 bags chocolate chips, 12 oz', either: [{ abstain: true }, { grams: 680.4 }] },
  { in: '3 3 oz cream cheese', abstain: true },
  { in: 'two thirds of 3 cups flour', either: [{ abstain: true }, { grams: 240 }] },
  { in: '6 oz each of butter', abstain: true },
  { in: '1 bag chocolate chips, 12 oz', ing: 'Chocolate Chips', grams: 340.2 },
  { in: '2 cups flour for 2 loaves', ing: FLOUR, qty: 2, grams: 240 },
  { in: 'one heaping half cup of the mashed bananas', ing: 'Bananas (mashed)', qty: 0.5, grams: 113.5 },

  // ── R2-4. An unexplained word behind a name of any length is its head: abstain, whatever the unit ──
  { in: '1 cup peanut butter chips', abstain: true },
  { in: '1 cup cream cheese frosting', abstain: true },
  { in: '1 cup brown rice syrup', abstain: true },
  { in: '1 cup sweet potato fries', abstain: true },
  { in: '1 cup maple syrup candy', abstain: true },
  { in: '1 cup almond flour cookies', abstain: true },
  { in: '1 cup tomato paste soup', abstain: true },
  { in: '1 cup sea salt flakes', abstain: true },
  { in: '2 tbsp olive oil spray', abstain: true },
  { in: '1 cup whole wheat flour tortillas', abstain: true },
  { in: '200 g cream cheese frosting', abstain: true },
  { in: '100 g peanut butter cups', abstain: true },
  { in: '3 large egg white omelets', abstain: true },
  // …a known descriptor, a function word or a word of the matched name itself is explained
  { in: '1 cup peanut butter softened', ing: 'Peanut butter', grams: 270, minConf: 0.85 },
  { in: '2 cups chocolate chips for cookies', ing: 'Chocolate Chips', grams: 340, minConf: 0.85 },
  { in: 'um cup of big coconut flakes unsweetened', ing: 'Coconut (unsweetened, large flakes)', grams: 60 },
  { in: '1/3 cup of dried nonfat milk powder', ing: 'Dried nonfat milk (powdered)', grams: 37.3 },

  // ── R2-5. A state word the row does not have, in front of the name or set off behind it (volumes only) ──
  { in: '1 tsp ginger, ground', abstain: true },
  { in: '1 cup bananas, sliced', abstain: true },
  { in: '1 cup carrots, sliced', abstain: true },
  { in: '1 cup strawberries, whole', abstain: true },
  { in: '1 tsp ginger (ground)', abstain: true },
  { in: '1 tsp ginger - ground', abstain: true },
  { in: '1 cup cooked grits', abstain: true },
  { in: '1 cup cooked white rice', abstain: true },
  { in: '1 cup cooked bulgur', abstain: true },
  { in: '1 cup cooked steel cut oats', abstain: true },
  { in: '1 cup ground chia seeds', abstain: true },
  { in: '1 cup ground pistachios', abstain: true },
  { in: '1 cup chopped almonds', abstain: true },
  { in: '1 cup celery, sliced', abstain: true },
  { in: '1 cup zucchini, sliced', abstain: true },
  { in: '1 cup dried walnuts', abstain: true },
  // …by weight the state does not matter; a listed alias, the unmarked state and preparation after measuring are fine
  { in: '100 g chopped almonds', ing: 'Almonds, whole (unblanched)', grams: 100 },
  { in: '1 cup butter, melted', ing: 'Butter', grams: 226 },
  { in: '2 tbsp cocoa butter, chopped', ing: 'Cocoa butter', grams: 27 },
  { in: '1 cup whole milk', ing: MILK, grams: 227, minConf: 0.85 },
  { in: 'three tablespoons of fresh passion fruit puree', ing: 'Passion fruit purée', grams: 33.75 },
  { in: '1 cup walnuts, chopped', ing: 'Walnuts (chopped)', grams: 113 },
  { in: '1 cup pecans, finely chopped', ing: 'Pecans (diced)', grams: 114 },
  // unknown words set off behind the name: preparation is shown unsure, a word of another name abstains
  { in: '1 cup butter, cubed', ing: 'Butter', grams: 226, maxConf: UNSURE },
  { in: '1 cup milk, soy', abstain: true },

  // ── R2-6. A suffix is not evidence that a word is a participle or an adverb ──
  { in: '1 tsp celery seed', abstain: true },
  { in: '1 cup onion seed', abstain: true },
  { in: '1 cup corn seed', abstain: true },
  { in: '1 cup rice feed', abstain: true },
  { in: '1 cup oat seed', abstain: true },
  { in: '1 cup grape jelly', abstain: true },
  { in: '1 cup butter weed', abstain: true },
  { in: '1 cup flour sifted', ing: FLOUR, grams: 120 },
  { in: '1 cup butter softend', ing: 'Butter', grams: 226 },

  // ── R2-7. Size words are not state words; the descriptor window stops at a preposition; counts are not volumes ──
  { in: '2 large egg yolks', ing: 'Egg yolk (fresh)', qty: 2, grams: 28, minConf: 0.85 },
  { in: '3 large egg whites', ing: 'Egg white (fresh)', qty: 3, grams: 97.5, minConf: 0.85 },
  { in: '2 cups walnuts in a large bowl', ing: 'Walnuts (whole)', grams: 256 },
  { in: '1 cup blueberries in a large bowl', grams: 155 },
  { in: '1 large egg white', ing: 'Egg white (fresh)', grams: 32.5 },
  { in: '2 cups walnuts for the chopped salad', ing: 'Walnuts (whole)', grams: 256 },

  // ── R2-9. A slash between two numbers is a fraction, with or without spaces; never "or" ──
  { in: '1 /2 cup flour', ing: FLOUR, qty: 0.5, grams: 60, maxConf: 0.85 },
  { in: '1/ 2 cup flour', ing: FLOUR, qty: 0.5, grams: 60, maxConf: 0.85 },
  { in: '2 / 3 cup sugar', ing: SUGAR, grams: 132, maxConf: 0.85 },
  { in: '1 1 /2 cups flour', ing: FLOUR, qty: 1.5, grams: 180, maxConf: 0.85 },
  { in: '1.5/2 cups flour', abstain: true },
  { in: '175 g / 6 oz flour', ing: FLOUR, qty: 175, unit: 'gram', grams: 175 },

  // ── R2-10. A bare unit directly in front of a conversion target is a question with no amount ──
  { in: 'tsp to grams salt', abstain: true },
  { in: 'cup to grams flour', abstain: true },
  { in: 'cup in grams sugar', abstain: true },
  { in: 'tablespoon into ounces butter', abstain: true },
  { in: 'cup of sugar in grams', ing: SUGAR, qty: 1, grams: 198, maxConf: 0.85 },

  // ── R2-11. A second amount, or a bare number after the amount, needs a joiner or a repair cue ──
  { in: '1 cup - 2 tbsp flour', abstain: true },
  { in: '1 cup flour, remove 2 tablespoons', abstain: true },
  { in: '1 cup flour + 1/2 cup flour', either: [{ abstain: true }, { ing: FLOUR, grams: 180 }] },
  { in: 'flour, two cups — well, two and a half', either: [{ abstain: true }, { grams: 300 }] },
  { in: 'it was two cups of milk last time, this time three', either: [{ abstain: true }, { grams: 681 }] },
  { in: 'ten ounces flour, or was it twelve, yeah twelve', either: [{ abstain: true }, { grams: 340.2 }] },
  { in: 'a cup or two of flour', either: [{ abstain: true }, { grams: 180, maxConf: 0.85 }] },
  { in: '3 tbsp butter, 2', abstain: true },
  { in: '2 cups sugar... 3', abstain: true },
  { in: 'a cup of flour and then two', abstain: true },
  { in: '2 cups flour (3 if humid)', abstain: true },
  { in: '2 cups flour... 3 cups flour', abstain: true },
  { in: 'flour 200 grams 250 grams', abstain: true },
  { in: 'a teaspoon, tablespoon of vanilla', either: [{ abstain: true }, { grams: 14 }] },
  { in: '250 g flour, 1/2 cup', abstain: true },
  // …a repair cue, a joiner, the same amount again, or the same amount in the other kind of unit still work
  { in: '2 cups flour, actually 3', ing: FLOUR, qty: 3, grams: 360 },
  { in: '1 cup milk, then another half cup', ing: MILK, qty: 1.5, grams: 340.5 },
  { in: 'ricotta, one fourth cup, so a quarter cup of ricotta', ing: 'Cheese (Ricotta)', qty: 0.25 },
  { in: 'two tablespoons of rye chops, no, three, three tablespoons, hold on bud', ing: 'Rye Chops', qty: 3, unit: 'tablespoon' },
  { in: 'two hundred fifty grams flour about two cups', ing: FLOUR, qty: 250, unit: 'gram', grams: 250, maxConf: 0.85 },
  { in: '10 tbsp unsalted butter (1 stick plus 2 tbsp)', ing: 'Butter', qty: 10, grams: 141.3 },

  // ── R2-12. Among rows of the same food, the one that can answer in the unit that was said ──
  { in: '4 eggs, beaten', ing: EGG, qty: 4, grams: 200 },
  { in: '1 cup egg whites', ing: 'Egg whites (by volume)', qty: 1, unit: 'cup', grams: 242.4 },
  { in: '4 beaten eggs', ing: EGG, qty: 4, grams: 200 },
  { in: '2 tbsp egg white', ing: 'Egg whites (by volume)', grams: 30.3 },
  { in: '1/2 cup egg yolks', abstain: true },
  { in: '2 powdered egg whittes', either: [{ abstain: true }, { ing: 'Egg whites (dried)' }] },

  // ── R2-13. A short word respelt inside a longer name may be a word of its own ──
  { in: '1 cup cookie batter', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 rice cooker cup of rice', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 cup peanut batter', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 cup bread floor', either: [{ abstain: true }, { maxConf: UNSURE }] },
  { in: '1 cup penut butter', ing: 'Peanut butter', grams: 270 },
  { in: '2 cups confectoiners sugar', ing: "Confectioners' sugar (unsifted)", grams: 226, minConf: 0.5 },

  // ── R2 nits ──
  // 14: the plural of a one-letter unit keeps its capital
  { in: '2 Ts butter', ing: 'Butter', qty: 2, unit: 'tablespoon', grams: 28.25 },
  { in: '3 Ts sugar', ing: SUGAR, qty: 3, unit: 'tablespoon' },
  { in: '2 ts butter', ing: 'Butter', qty: 2, unit: 'teaspoon' },
  // 15: a fuzzy or partial reading must agree with the head of the name, not with any word of it
  { in: '1 cup grapes', abstain: true },
  { in: '1 cup coconuts', abstain: true },
  { in: '1 cup mince', abstain: true },
  { in: '1 cup nuts', abstain: true },
  // 16 (every abstention is pinned at or below 0.1) is checked by the runner for all `abstain: true` cases
  { in: '1 cup egg yolks', abstain: true },
  { in: '3 cloves garlic', abstain: true },
  // 17: an amount that rounds to nothing
  { in: '0.0000001 g flour', abstain: true },
  { in: '0.001 g salt', abstain: true },
  // 18: mutants that survived — a bare-number correction, "¾", rounding
  { in: '2 cups flour, make that 3', ing: FLOUR, qty: 3, unit: 'cup', grams: 360 },
  { in: '2 tbsp sugar, make it 4', ing: SUGAR, qty: 4, unit: 'tablespoon', grams: 49.5 },
  { in: '¾ cup flour', ing: FLOUR, qty: 0.75, grams: 90 },
  { in: '¼ cup flour', ing: FLOUR, qty: 0.25, grams: 30 },
  { in: '⅔ cup sugar', ing: SUGAR, qty: 2 / 3, grams: 132 },
  { in: '1 ¾ cups flour', ing: FLOUR, qty: 1.75, grams: 210 },
  { in: '1 tbsp butter', ing: 'Butter', gramsExact: 14.1 },          // 14.125: one decimal from 10 g up
  { in: '1 tsp butter', ing: 'Butter', gramsExact: 4.71 },           // 4.708: two decimals below 10 g
  { in: '1/8 tsp salt', ing: 'Salt (table)', gramsExact: 0.75 },
  { in: '1 lb 1 oz butter', ing: 'Butter', gramsExact: 481.9 },      // 481.94
  // 19: containers with the size in brackets or hyphenated; a hesitation between number and unit
  { in: '2 (8 oz) packages cream cheese', ing: CREAM_CHEESE, grams: 453.6, maxConf: 0.85 },
  { in: 'one 8-oz block of cream cheese', ing: CREAM_CHEESE, grams: 226.8 },
  { in: '3 (8 ounce) packages cream cheese, softened', ing: CREAM_CHEESE, grams: 680.4, maxConf: 0.85 },
  { in: "three, erm, tablespoons of, what's it called, cornstarch", ing: 'Cornstarch', qty: 3, unit: 'tablespoon', grams: 21 },
  { in: '1 pkg (8 oz) cream cheese', ing: CREAM_CHEESE, grams: 226.8 },
  // without "each" the bracket may be the total (third review): declined
  { in: '2 cans (15 oz) pumpkin puree', abstain: true },
  { in: 'two, um, cups of flour', ing: FLOUR, qty: 2, grams: 240 },
  // Pieces that are melted or pressed together are a different cup; fats, syrups and powders are not pieces.
  { in: '1 cup melted chocolate chips', abstain: true },
  { in: '1 cup chocolate chips, melted', abstain: true },
  { in: '1 cup melted shredded cheese', abstain: true },
  { in: '1 cup packed shredded coconut', abstain: true },
  { in: '100 g melted chocolate chips', grams: 100 },
  { in: '1 cup melted butter', ing: 'Butter', grams: 226 },
  { in: '1 cup melted coconut oil', ing: 'Coconut oil', grams: 226 },
  { in: '1 cup softened cream cheese', ing: 'Cream cheese', grams: 227 },
  { in: '1 cup packed brown sugar', grams: 213 },
  { in: '1 cup sugar, cinnamon', either: [{ abstain: true }, { ing: 'Cinnamon-Sugar', maxConf: 0.5 }] },
  // A per-item row weighs its own item: garlic is listed per head, so cloves are not counted as heads.
  { in: '2 garlic cloves', abstain: true },
  { in: '4 garlic cloves, minced', abstain: true },
  { in: '2 garlic', abstain: true },
  { in: '3 eggs', ing: 'Egg (fresh)', grams: 150 },
  // A bracketed size after a count of containers multiplies only with "each".
  { in: '2 cans (about 3 cups) pumpkin', abstain: true },
  { in: '2 packages (16 oz) cream cheese', abstain: true },
  { in: '4 servings (2 cups) milk', abstain: true },
  { in: '2 cans (15 oz each) pumpkin', grams: 850.5, maxConf: 0.85 },
  { in: '1 pkg (8 oz) cream cheese', ing: 'Cream cheese', grams: 226.8 },
  // An adverb in front of a known descriptor, and preparation after a row whose form was said.
  { in: '1 cup freshly grated parmesan', ing: 'Cheese (grated Parmesan)', grams: 100 },
  { in: '1 cup thinly sliced almonds', ing: 'Almonds (sliced)', grams: 86 },
  { in: '1 cup chopped pecans, toasted', ing: 'Pecans (diced)', grams: 114 },
  { in: '1 cup sliced almonds, toasted', ing: 'Almonds (sliced)', grams: 86 },
  { in: '1 cup sugar, divided', grams: 198 },
  { in: '3 eggs, separated', grams: 150 },
  // A conjunction behind the name followed by an unknown food is a list.
  { in: '1 cup rice and beans', abstain: true },
  { in: '1 cup oil and vinegar', abstain: true },
  { in: '1 cup salt and vinegar chips', abstain: true },
  { in: '1 cup rice with beans', abstain: true },
  { in: '1 cup half and half', grams: 238.7 },
  // A spaced slash is a fraction only when it is a proper one in front of a measure.
  { in: '2 / 3 eggs', abstain: true },
  { in: '11 /2 cups flour', abstain: true },
  { in: '6 / 175 g butter', abstain: true },
  // ── Egg sizes: USDA whole-egg weights; whites and yolks scaled from the large row by the same ratio ──
  { in: '3 jumbo eggs', ing: EGG, qty: 3, unit: null, grams: 189 },
  { in: '3 extra large eggs', ing: EGG, qty: 3, unit: null, grams: 168 },
  { in: '2 extra-large eggs', ing: EGG, qty: 2, unit: null, grams: 112 },
  { in: '2 x-large eggs', ing: EGG, qty: 2, unit: null, grams: 112 },
  { in: '2 XL eggs', ing: EGG, qty: 2, unit: null, grams: 112 },
  { in: '4 lg eggs', ing: EGG, qty: 4, unit: null, grams: 200 },
  { in: '2 medium eggs', ing: EGG, qty: 2, unit: null, grams: 88 },
  { in: '2 small eggs', ing: EGG, qty: 2, unit: null, grams: 76 },
  { in: '2 eggs, jumbo', ing: EGG, qty: 2, unit: null, grams: 126 },
  { in: 'a jumbo egg', ing: EGG, qty: 1, unit: null, grams: 63 },
  { in: '2 xl egg whites', ing: 'Egg white (fresh)', qty: 2, unit: null, grams: 72.8 },
  { in: '2 extra-large egg whites', ing: 'Egg white (fresh)', qty: 2, unit: null, grams: 72.8 },
  { in: '1 small egg yolk', ing: 'Egg yolk (fresh)', qty: 1, unit: null, grams: 10.6 },
  { in: '3 eggs', ing: EGG, qty: 3, unit: null, grams: 150 },
  // a spaced "x" after a number is a multiplier, not "extra"
  { in: '2 x large eggs', either: [{ abstain: true }, { ing: EGG, qty: 2, unit: null, grams: 100 }] },
  // a size after the egg counts only when it ends the phrase
  { in: '2 eggs (small saucepan)', either: [{ abstain: true }, { ing: EGG, qty: 2, unit: null, grams: 100 }] },
  { in: '1 egg, small pinch salt', either: [{ abstain: true }, { ing: EGG, qty: 1, unit: null, grams: 50 }] },
  // two different sizes on one egg: no answer
  { in: '1 small extra large egg', abstain: true },
  // a size only applies to a count: a cup of beaten eggs weighs the same whatever the size
  { in: '1 cup jumbo eggs, beaten', either: [{ abstain: true }, { ing: 'Eggs (whole, beaten)', grams: 240.1 }] },
];

// ─── Runner ──────────────────────────────────────────────────────────────────

const near = (a, b) => (a == null || b == null ? a === b : Math.abs(a - b) <= Math.max(Math.abs(b) * 0.02, 0.011));

function check(r, want) {
  const shown = r.grams != null && r.confidence >= SHOW;
  const problems = [];
  if (want.abstain) {
    if (shown) problems.push(`expected no answer, got ${r.grams} g of ${r.ingredient} at ${r.confidence}`);
    if (!shown && !r.abstain) problems.push('hidden but abstain is not set');
    if (!shown && r.confidence > 0.1) problems.push(`abstained at confidence ${r.confidence}, expected at most 0.1`);
    return problems;
  }
  const slots = 'ing' in want || 'qty' in want || 'unit' in want || 'grams' in want || 'gramsExact' in want;
  if (slots && !shown) problems.push(`expected an answer, got none (${r.abstain}, confidence ${r.confidence})`);
  if (shown && r.abstain) problems.push('shown but abstain is set');
  if (shown && !Number.isFinite(r.grams)) problems.push(`grams is ${r.grams}`);
  if ('ing' in want && r.ingredient !== want.ing) problems.push(`ingredient ${r.ingredient}, expected ${want.ing}`);
  if ('qty' in want && !near(r.quantity, want.qty)) problems.push(`quantity ${r.quantity}, expected ${want.qty}`);
  if ('unit' in want && r.unit !== want.unit) problems.push(`unit ${r.unit}, expected ${want.unit}`);
  if ('gramsExact' in want && r.grams !== want.gramsExact) problems.push(`grams ${r.grams}, expected exactly ${want.gramsExact}`);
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
// A literal alias or name must resolve to its target (aliases win over names).
{
  const names = new Set(ingredients.map(i => i.name));
  const lower = new Map(Object.entries(aliases).map(([a, n]) => [a.toLowerCase(), n]));
  const list = [...Object.entries(aliases).filter(([, n]) => names.has(n)), ...ingredients.map(i => [i.name, i.name])];
  let ok = 0; const wrong = [];
  for (const [text, name] of list) {
    const aliasTarget = lower.get(text.toLowerCase());
    const target = aliasTarget && names.has(aliasTarget) ? aliasTarget : name;
    const input = `100 g ${text}`;
    const a = parse(input);
    const good = r => r.grams != null && r.confidence >= SHOW && r.ingredient === target && near(r.grams, 100);
    if (good(a)) ok++; else wrong.push(`${input} → ${a.ingredient} (${a.abstain ?? `confidence ${a.confidence}`}), expected ${target}`);
    if (good(a) && a.confidence < 0.9) wrong.push(`${input} → confidence ${a.confidence}, expected at least 0.9 for a literal name`);
  }
  console.log(`alias round-trip: ${ok}/${list.length} resolve`);
  if (wrong.length) fail('alias round-trip', [...wrong.slice(0, 20), wrong.length > 20 ? `… and ${wrong.length - 20} more` : ''].filter(Boolean));
}

// ─── The examples on the start page ──────────────────────────────────────────
{
  const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
  const lines = [...html.matchAll(/class="example-chip" data-value="([^"]+)"/g)].map(m => m[1]);
  if (!lines.length) fail('start page examples', ['none found in src/index.html']);
  for (const line of lines) {
    const r = parse(line);
    if (r.grams == null || r.confidence < SHOW) fail(`start page example ${JSON.stringify(line)}`, [`no answer (${r.abstain})`]);
  }
}

if (failed) { console.log(`\n${failed} failure${failed === 1 ? '' : 's'}`); process.exit(1); }
console.log('all parser fixtures pass');
