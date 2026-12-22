// "Did you mean" without the model: ambiguous foods, ambiguous amounts, corrections, and lines left alone.
import assert from 'node:assert/strict'
import { ingredients, units, aliases, byName } from '../scripts/nl/label.mjs'
import { loadData, parse } from '../src/pipeline-a.js'
import { parserView, unitTable } from '../src/router.js'
import { suggest, spellingIndex, mergeSame, ambiguousFor, bestCorrection, foodWords, niceNumber, sound } from '../src/suggest.js'
import table from '../data/ambiguous.json' with { type: 'json' }

loadData(ingredients, units, aliases)
const ctx = { byName, units, unitsByCanonical: unitTable(units), index: spellingIndex(ingredients, aliases) }
const canonical = u => units.lookup[u]?.canonical ?? u
function ask(text, enc = null) {
  const result = parse(text), par = parserView(result, canonical)
  return { ...suggest(text, result, par.shown ? par : null, enc, ctx), shown: par.shown ? par : null }
}
const grams = r => r.suggest?.options.map(o => Math.round(o.grams))
let n = 0
const test = (name, f) => { try { f(); n++ } catch (e) { console.error(`FAILED: ${name}`); throw e } }

test('the table names real rows, and no term twice', () => {
  const seen = new Set()
  for (const row of table) {
    for (const t of row.terms) { assert(!seen.has(t), t); seen.add(t) }
    for (const o of row.options) assert(byName.has(o.ingredient), o.ingredient)
  }
})

test('an ambiguous food: options, most likely first', () => {
  const r = ask('1 tbsp kosher salt')
  assert.equal(r.suggest.kind, 'ingredient')
  assert.deepEqual(r.suggest.options.map(o => o.label), ['Diamond Crystal', "Morton's"])
  assert.deepEqual(grams(r), [8, 16])
  assert.equal(ask('1 cup coconut').shown, null)
  assert.equal(ask('1 cup coconut').suggest.options[0].ingredient, 'Coconut (sweetened, shredded)')
})
test('the answer already shown leads', () => {
  for (const line of ['1 cup cherries', '1 cup carrots', '1 tbsp starch', '1/4 cup powdered milk', '1 cup brown rice', '1 cup hazlenuts']) {
    const r = ask(line)
    assert(r.shown, line); assert(r.suggest, line)
    assert.equal(r.suggest.options[0].ingredient, r.shown.ingredient, line)
  }
})
test('equal weights are one option, and one option is an answer', () => {
  const r = ask('1 cup chocolate')
  assert.deepEqual(r.suggest.options[0].also.map(a => a.label), ['chips', 'chunks'])
  assert.equal(mergeSame([{ ingredient: 'a', grams: 100 }, { ingredient: 'b', grams: 104 }, { ingredient: 'c', grams: 120 }]).length, 2)
  const byWeight = ask('8 oz chocolate')
  assert.equal(byWeight.suggest, null)
  assert.equal(Math.round(byWeight.settled.grams), 227)
})
test('words with one standard meaning are not questioned', () => {
  for (const line of ['1 cup flour', '1 cup sugar', '2 tbsp butter', '1 cup milk', '1/4 cup oil', '1 tsp salt', '2 eggs', '1 tbsp honey', '8 oz coconut', '100 g cherries', '1 cup peanuts']) {
    assert.equal(ask(line).suggest, null, line)
  }
})
test('saying which kind settles it', () => {
  for (const line of ['1 cup dried cherries', '1 cup sliced almonds', "1 tbsp morton's kosher salt", '1 cup chopped walnuts', '1/3 cup dry milk powder, instant']) assert.equal(ask(line).suggest, null, line)
  assert.equal(ambiguousFor('garlic', '1 cup sliced garlic').length, 1)
})

test('ambiguous amounts', () => {
  assert.deepEqual(grams(ask('2 8 oz cream cheese')), [454, 227])
  assert.equal(ask('2 8 oz cream cheese').suggest.options[0].label, '2 × 8 oz')
  assert.deepEqual(grams(ask('11/2 cups flour')), [180, 660])          // 1 1/2 with the space lost
  assert.deepEqual(grams(ask('1 1 2 cups flour')), [180, 240])
  assert.deepEqual(grams(ask('1-2 T butter')), [21, 14, 28])           // T is a tablespoon
  assert.deepEqual(grams(ask('12 2 oz chocolate')), [680, 57])
  assert.equal(grams(ask('1 3 cups milk')).length, 2)                  // never a single reading with no way out
  assert.deepEqual(grams(ask('2 or 3 cups milk')).length, 3)
  assert.deepEqual(ask('2 spoons of honey').suggest.options.map(o => o.unit), ['tablespoon', 'teaspoon'])
  assert.deepEqual(grams(ask('13 cup sugar'))[0], 66)
})
test('plain amounts are left alone', () => {
  for (const line of ['1 1/2 cups flour', '1½ cups flour', '1-1/2 cups flour', '2 14 oz cans condensed milk', 'one 14 oz can condensed milk', '1 cup plus 2 tbsp flour', '12 cups flour', '1.5 cups flour',
    'two cups, no, three cups flour', '1 cup (120 g) flour', 'two and a half cups flour']) assert.equal(ask(line).suggest, null, line)
})

const enc = (label, p) => ({ ingredient: label, shown: true, p: [p, 1, 1], topIngredients: [{ label, p }], quantity: 1, unit: 'cup' })
test('several measures on a line are the parser\'s business', () => {
  for (const line of ['2 cups flour plus 1-2 tbsp for dusting', '1/2 cup plus 1 or 2 tablespoons water', '1 lb 8 to 10 oz flour', '1 cup butter (1-2 sticks)', '1 stick plus 1 to 2 tbsp butter',
    '2 1 lb boxes powdered sugar', '2 8 oz containers sour cream', '1 2 oz chocolate']) {
    const r = ask(line)
    assert.equal(r.suggest, null, line); assert.equal(r.settled, null, line)
  }
})
test('a row that does not fit what was said is not settled on', () => {
  for (const line of ['1 cup cooked carrots', '1 cup whole strawberries', '1 cup coconut, not sweetened']) { const r = ask(line); assert.equal(r.suggest, null, line); assert.equal(r.settled, null, line) }
})
test('a lost slash is a typing slip, not a spoken number, and twelve is an amount', () => {
  const lead = line => grams(ask(line))?.[0] ?? null, shown = line => Math.round(ask(line).shown.grams)
  for (const n of [12, 13, 14, 18, 23, 34]) for (const u of ['teaspoon']) assert.equal(lead(`${n} ${u} sugar`), shown(`${n} ${u} sugar`), `${n} ${u}`)
  for (const n of ['twelve', 'thirteen', 'fourteen', 'eighteen']) for (const u of ['teaspoon', 'tablespoon', 'cup']) assert.equal(ask(`${n} ${u} of sugar`).suggest, null, `${n} ${u}`)
  assert.equal(ask('12 tablespoon butter').suggest, null)
  assert.equal(lead('14 cup sugar'), 50)
  assert.equal(ask('a 12 cup bag of flour').suggest, null)
  assert.deepEqual([lead('2 12 cups flour'), lead('1 34 cups flour'), lead('2 14 cups flour')], [300, 210, 270])
})
test('a number of measured things is multiplied', () => {
  for (const line of ['two 1 cup scoops flour', '5 1 cup jars honey', '3 1 pint containers sour cream', '2 1 quart bottles milk', 'four 1 stick packs butter', 'two 1-cup bags chocolate chips']) assert.equal(ask(line).suggest, null, line)
  assert.deepEqual(['2-8 oz packages cream cheese', '4 - 8 oz packages butter', '1-4 oz package butter'].map(l => grams(ask(l))[0]), [454, 907, 113])
  for (const [a, b] of [[10, 12], [12, 16], [14, 16], [5, 6], [2, 3], [3, 4]]) for (const box of ['bags', 'packages', 'cans', 'bag']) {
    assert.equal(ask(`${a}-${b} oz ${box} chocolate chips`).suggest.options[0].quantity, (a + b) / 2, `${a}-${b} ${box}`)
  }
  assert.deepEqual(grams(ask('a 2-3 lb bag of flour'))[0], 1134)
})
test('the answer the parser shows leads the amounts', () => {
  for (const a of ['2 3', '3 2', '1 3', '2 half', '4 quarter', '5 1', '2 or 3', '1-2', '12', '1 1 2']) for (const u of ['cup', 'cups', 'tablespoon', 'tablespoons', 'oz', 'sticks']) {
    const r = ask(`${a} ${u} butter`)
    if (r.shown && r.suggest) assert(Math.abs(r.suggest.options[0].grams / r.shown.grams - 1) < 0.02, `${a} ${u}`)
  }
})
test('"two one half cups" lost its "and"', () => {
  assert.deepEqual(grams(ask('three one third cups sugar')), [660, 198])
  assert.equal(ask('one third cup sugar').suggest, null)
})
test('an amount question never hides another food', () => {
  const foods = [['blackberries', 'Blueberries (fresh or frozen)'], ['celery salt', 'Celery (diced)'], ['whipped cream', 'Heavy cream'], ['cranberry juice', 'Cranberries (fresh or frozen)'], ['peanut brittle', 'Peanut butter'], ['soy nuts', 'Pine nuts'], ['apple chips', 'Pineapple (dried)'], ['coffee creamer', 'Cream (heavy cream, light cream, or half & half)'], ['ground ginger', 'Ginger (fresh, sliced)'], ['coconut, not sweetened', 'Coconut (sweetened, shredded)']]
  for (const amount of ['2-3 cups', '1 or 2 cups', '2 half cups', 'a spoon of', '2 12 cups', '1-2 tsp']) for (const [food, label] of foods) {
    const line = `${amount} ${food}`, e = enc(label, 0.95)
    assert.equal(ask(line).suggest, null, line); assert.equal(suggest(line, parse(line), null, e, ctx).suggest, null, line)
    // the model answers it all the same: then the food that was weighed is named
    const shown = { ...e, grams: 100 }, r = suggest(line, parse(line), shown, shown, ctx).suggest
    if (r) assert.equal(r.phrase, label.toLowerCase(), line)
  }
  // a food that the parser reads and the router took back
  for (const line of ['2-3 cups hot sauce', '2 half cups hot sauce']) assert.equal(suggest(line, parse(line), null, { ...enc(null, 0.2), ingredient: null, shown: false, topIngredients: [], p: [0.99, 1, 1] }, ctx).suggest, null, line)
  const r = suggest('2-3 cups shugar', parse('2-3 cups shugar'), null, enc('Sugar (granulated white)', 0.99), ctx).suggest
  assert.deepEqual([r.struck, r.phrase], ['shugar', 'sugar'])
})
test('a number and the rest of a mixed number', () => {
  for (const l of ['2 .5 cups flour', '2 1 half cups flour', '2 1 1/2 cups flour', 'two one half cups flour']) assert.equal(grams(ask(l))[0], 300, l)
  assert.equal(grams(ask('1 1 half cups sugar'))[0], 297)
  assert.equal(grams(ask('two one-half cups flour'))[0], 120)
})
test('a model answer outside the readings does not replace them', () => {
  const alone = ask('4 quarter cups sugar'), e = { ...enc('Sugar (granulated white)', 0.99), quantity: 0.25, unit: 'cup', grams: 49.5 }
  const r = suggest('4 quarter cups sugar', parse('4 quarter cups sugar'), e, e, ctx)
  assert.deepEqual(r.suggest.options.map(o => o.grams), [...alone.suggest.options.map(o => o.grams), 49.5])
})
test('numbers of two words are one number', () => { for (const l of ['twenty five grams of butter', 'a hundred and twenty five ml milk', 'thirty two ounces of flour']) assert.equal(ask(l).suggest, null, l) })
test('a spoon', () => assert.deepEqual(['a spoon of sugar', 'half a spoon of salt', 'one spoon of honey'].map(l => ask(l).suggest?.options.length), [2, 2, 2]))
test('a correction corrects something', () => {
  for (const [line, label] of [['1 cup sifted flour', 'All-Purpose Flour'], ['1 cup strawberry preserves', 'Jam or preserves'], ["1 cup hershey's cocoa", 'Cocoa (unsweetened)'], ['1 cup garbanzos', 'Chickpea flour'], ['1 tsp salt flakes', 'Malted Wheat Flakes']]) {
    const e = { ...enc(label, 0.95), quantity: 1, unit: 'cup', grams: 100 }
    for (const shown of [null, e]) assert.equal(suggest(line, parse(line), shown, e, ctx).suggest?.kind === 'correction', false, line)
  }
})
test('what the line rules out is not offered', () => {
  assert.equal(ask('1 cup coconut, not sweetened', enc('Coconut (sweetened, shredded)', 0.6)).suggest, null)
})
test('proper words for other foods are not slips', () => {
  for (const [line, label] of [['1 cup blackberries', 'Blueberries (fresh or frozen)'], ['1 cup peanut brittle', 'Peanut butter'], ['1 cup diced potato', 'Mashed potatoes'], ['1 tsp celery salt', 'Celery (diced)'], ['1 cup smoked almonds', 'Almonds (sliced)']]) {
    assert.equal(ask(line, enc(label, 0.9)).suggest, null, line)
  }
})
test('coarse salt is a question even when the model answers table salt', () => {
  const e = { ...enc('Salt (table)', 0.99), quantity: 1, unit: 'tablespoon', grams: 18 }
  assert.deepEqual(suggest('1 tbsp coarse salt', parse('1 tbsp coarse salt'), e, e, ctx).suggest.options.map(o => Math.round(o.grams)), [8, 16])
})

test('corrections', () => {
  for (const [line, ingredient, word, model] of [
    ['1 cup shugar', 'Sugar (granulated white)', 'sugar', enc('Sugar (granulated white)', 0.98)],
    ['1 cup semi leena', 'Semolina Flour', 'semolina flour', null],            // certain enough without the model
    ['1 cup semi leena', 'Semolina Flour', 'semolina flour', enc('Nutella', 0.4)],   // and against its guess
  ]) {
    const r = ask(line, model)
    assert.equal(r.suggest?.kind, 'correction', line)
    assert.equal(r.suggest.options.length, 1)
    assert.equal(r.suggest.options[0].ingredient, ingredient)
    assert.equal(r.suggest.options[0].label, word)
  }
})
test('other foods are not corrected into ours', () => {
  for (const line of ['1 cup soy sauce', '1 cup peas', '1 cup almond milk', '1 tsp cinnamon', '1 cup black beans', '1 cup coconut water', '1 cup oat milk', '1 tsp cream of tartar', '1 cup love', 'hello', '']) {
    const r = ask(line)
    assert.equal(r.suggest, null, line); assert.equal(r.settled, null, line)
  }
})
test('a guess the model shares is not questioned; one it does not share is', () => {
  assert.equal(ask('1 cup cookie batter', enc('Cookie butter', 0.6)).suggest.kind, 'correction')
  assert.equal(ask('1 cup cookie batter', enc('Cookie butter', 0.99)).suggest, null)
})

test('an answer only the model could give is marked as a correction', () => {
  const e = { ...enc('Sugar (granulated white)', 0.99), grams: 198 }
  const s = suggest('1 cup shugar', parse('1 cup shugar'), e, e, ctx).suggest
  assert.equal(s.kind, 'correction'); assert.equal(s.options[0].grams, 198); assert.equal(s.phrase, 'shugar')
})

test('helpers', () => {
  assert.equal(niceNumber(1.5), '1½'); assert.equal(niceNumber(1 / 3), '⅓'); assert.equal(niceNumber(2), '2'); assert.equal(niceNumber(2.27), '2.27')
  assert.equal(sound('quinoa') === sound('kinoa'), true)
  assert.equal(foodWords('a cup of dry keen wah, please', units), 'dry keen wah')
  assert.equal(bestCorrection('tahnii', null, ctx.index).ingredient, 'Tahini paste')
})
console.log(`suggest: ${n} passed`)
