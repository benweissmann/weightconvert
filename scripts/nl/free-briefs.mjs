// Write briefs for the free-form writing round: one file per brief in data/nl/free/briefs/.
//   node scripts/nl/free-briefs.mjs
import { mkdirSync, writeFileSync } from 'fs';
import { ingredients, ROOT } from './label.mjs';

const OUT = `${ROOT}/data/nl/free/briefs`;
mkdirSync(OUT, { recursive: true });
const CONTEXTS = [
  ['pasted-recipe', 'Lines copied from recipe blogs and recipe sites and pasted in whole: gram or ounce amounts in parentheses, prep notes after a comma ("sifted", "melted and cooled", "at room temperature"), unicode fractions (½ ¾ ⅓), "1 c.", "Tbsp", bullet characters or leading dashes, trailing notes like "(see note)".'],
  ['uk-metric', 'Cooks in the UK, Ireland, Australia and New Zealand: metric weights and volumes, British names (plain flour, caster sugar, icing sugar, self-raising flour, bicarbonate of soda, golden syrup, double cream), "dessertspoon" avoided, "200g", "250 ml", "1 tbsp", "a heaped tsp".'],
  ['euro-decimal', 'Home bakers in continental Europe and Latin America typing in English: comma decimals ("0,5 l", "1,5 kg", "2,5 dl" avoided), metric units, "gr" for grams, missing articles, European word order, occasional native words for units.'],
  ['packages', 'People working from packaged goods: "two 14 oz cans", "a 12 oz bag of chips", "one 8 ounce package of cream cheese", "a stick and a half of butter", "half a 1 lb box", "3 sticks", "a pound of butter". Include foods not in the list (canned tomatoes, chickpeas, frozen spinach) about a quarter of the time.'],
  ['lookalikes', 'Foods that look or sound like list entries but are different: peas vs pears, coconut water vs coconut milk, almond extract vs almond flour, rice vs rice flour, corn vs cornmeal vs cornstarch, cocoa butter vs cocoa, apple juice vs applesauce, oat milk vs oats. About half the lines should be the list entry, half a similar food that is NOT in the list (label null).'],
  ['ranges', 'Ranges and approximate amounts: "2-3 tbsp", "1 to 1 1/2 cups", "between 100 and 150 g", "3 or 4 tablespoons", "about 2 cups, maybe a bit more", "a scant cup", "a heaping teaspoon".'],
  ['mixed-units', 'Compound and mixed amounts: "1 lb 4 oz", "1 cup plus 2 tablespoons", "a cup and a half", "2 cups minus 2 tbsp" (label the arithmetic in the first unit), "a tablespoon and a half", "1 1/2 sticks", "3 tsp" style.'],
  ['asr-errors', 'Voice dictation with speech-recognition mistakes left in: homophones (flower, too cups, for tablespoons, a hole cup, thyme, serial), split or merged words ("table spoon", "tea spoons", "half cup", "quarter cup"), dropped words, odd capitalisation, numbers as words or digits at random.'],
  ['non-native', 'People whose first language is not English: unusual word order, missing plurals or articles, literal translations ("one spoon big of sugar" style is too odd; keep it understandable), unit words from other languages occasionally.'],
  ['texting', 'Teenagers and busy parents typing on a phone: lowercase, abbreviations (tbs, tsp, c, oz, lb, stk), slang, "pls", "how much is", missing spaces ("2cups", "100g"), a few emoji-free exclamations, typos.'],
  ['old-cookbook', 'Old family recipe cards and community cookbooks: "1 c. sifted flour", "2 T. butter", "1 t. soda", "oleo", "Crisco", "scant cup", "a pinch", capitalised words, "lg." eggs, "pkg.", "sq." of chocolate.'],
  ['questions', 'Questions and requests: "how many grams is 3/4 cup of sugar", "what does a stick of butter weigh", "is 2 cups of flour 250g?" (label the 2 cups), "convert 1.5 oz cocoa", "need half a cup of brown sugar in grams", reversed questions ("how much is 200 g of butter in cups", label the 200 g).'],
  ['brands', 'People naming brands and product lines: King Arthur flours and mixes, Ghirardelli, Nestlé Toll House, Domino, C&H, Bob\'s Red Mill, Gold Medal, Crisco, Hershey\'s, Philadelphia, Karo, Kerrygold. Label the generic list entry the product is, or null if no entry fits.'],
  ['counts', 'Whole items and counts: eggs, egg yolks and whites, bananas, apples, lemons, limes, cloves, chocolate squares, marshmallows, graham crackers, "2 large eggs", "a banana, mashed", "3 egg whites", "one lemon (zested)". Only label a count when the list entry is a per-item food; otherwise use a measured amount or null.'],
  ['terse', 'Very terse lines from experienced bakers: "flour 2c", "sug 100g", "bttr 1 stk", "bf 500", "salt 1t", "yeast 7g", "milk 1c warm". If no unit is given and the meaning is not clear, add one; keep every line unambiguous.'],
  ['rambling', 'Long rambling dictation while cooking: context before and after ("ok so for the frosting I\'m going to need", "hang on the oven\'s beeping"), self-corrections (wait, no, actually, I mean, make that, scratch that), repeated words, asides to kids or pets.'],
  ['specialty', 'Gluten-free, vegan, keto and allergy bakers: specialty flours, sugar substitutes, egg replacers, plant milks and butters, nut flours, psyllium, xanthan gum, flax and chia, alongside foods not in the list (aquafaba, tapioca pearls).'],
  ['metric-spoons', 'Metric spoons and millilitres: "15 ml oil", "5ml vanilla", "250 ml milk", "a 15 ml spoon", "1 dessert spoon" avoided, "2 x 5ml", "0.5 l", "half a litre of cream".'],
  ['formatting', 'Odd formatting and typing: "1½ cups", "¾c", "1-1/2 cups", "1 1/2cups", "2tbsp", "2 Tbs.", "1/4C", "1/2 lb.", all caps, double spaces, trailing punctuation, quotation marks, numbered list prefixes ("3."), extra words in brackets.'],
  ['spoken-numbers', 'Spoken numbers dictated oddly: "one point five cups", "a quarter of a cup", "three fourths", "two and three quarter", "a half a cup", "one and a third", "zero point two five", "a couple tablespoons" (exactly 2), "a dozen eggs".'],
  ['out-of-db', 'Things that are not in the list: meats, vegetables, herbs, sauces, drinks, non-food ("a pinch of love", "two cups of patience"), and incomplete lines ("how much is a cup", "flour"). About 60% null labels; the rest are ordinary list foods mixed in so the batch is not all null.'],
  ['professional', 'Professional and serious home bakers: "500g bread flour", "T65", "levain" avoided unless in the list, hydration talk around one amount, "10 g fine sea salt", "AP", "KA bread flour", "osmotolerant yeast", grams and kilograms mostly.'],
  ['kids-learners', 'Children and beginners: simple words, spelling mistakes, unsure phrasing ("is it a big spoon or small spoon... the big one"), "the white powder baking soda", plain descriptions of a food instead of its name where a reader would still be sure.'],
  ['holiday', 'Holiday and special-occasion baking: cookies, pies, fruitcake, gingerbread, latkes, mooncakes, paczki, sufganiyot; candied fruit, nuts, spices, molasses, corn syrup, evaporated and condensed milk, pumpkin, mincemeat (null if not in the list).'],
];
// Seeded shuffle so a rerun gives the same briefs.
let seed = 20261221;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const names = ingredients.map(i => i.name);
const sample = n => { const a = [...names]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
let k = 0;
const index = [];
for (let rep = 0; rep < 2; rep++) for (const [tag, text] of CONTEXTS) {
  const id = String(k).padStart(2, '0');
  const writer = (k + rep) % 2 === 0 ? 'opus' : 'fable';
  const brief = `# Brief ${id}: ${tag}\n\n${text}\n\nWrite 120 lines. Use many different foods: draw at least half of the lines from this sample of the list (other list foods are fine too):\n\n${sample(40).map(n => `- ${n}`).join('\n')}\n`;
  writeFileSync(`${OUT}/brief-${id}.md`, brief);
  index.push({ id, tag, writer, labeller: writer === 'opus' ? 'fable' : 'opus' });
  k++;
}
writeFileSync(`${ROOT}/data/nl/free/briefs.json`, JSON.stringify(index, null, 1));
console.log(`wrote ${index.length} briefs`);
