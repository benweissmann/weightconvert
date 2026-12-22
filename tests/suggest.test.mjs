// "Did you mean" without the model: ambiguous foods, ambiguous amounts, corrections, and lines left alone.
import assert from 'node:assert/strict'
import { ingredients, units, aliases, byName } from '../scripts/nl/label.mjs'
import { loadData, parse } from '../src/pipeline-a.js'
import { parserView, unitTable } from '../src/router.js'
import { suggest, plainAmount, spellingIndex, mergeSame, ambiguousFor, bestCorrection, foodWords, niceNumber, sound, unitSlip, properName } from '../src/suggest.js'
import table from '../data/ambiguous.json' with { type: 'json' }

loadData(ingredients, units, aliases)
const ctx = { byName, units, unitsByCanonical: unitTable(units), index: spellingIndex(ingredients, aliases) }
const canonical = u => units.lookup[u]?.canonical ?? u
function ask(text, enc = null) {
  const result = parse(text), par = parserView(result, canonical)
  return { ...suggest(text, result, par.shown ? par : null, enc, ctx), shown: par.shown ? par : null }
}
const enc = (label, p) => ({ ingredient: label, shown: true, p: [p, 1, 1], topIngredients: [{ label, p }], quantity: 1, unit: 'cup' })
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
test('options that the loaded data lacks are dropped, and the rest is not taken for an answer', () => {
  for (const row of table) for (const missing of [...row.options.map(o => [o]), row.options.slice(1), row.options]) {
    const names = new Set(missing.map(o => o.ingredient)), old = { ...ctx, byName: new Map([...byName].filter(([k]) => !names.has(k))) }
    for (const term of row.terms) for (const e of [null, enc(row.options[0].ingredient, 0.5)]) {
      const line = `1 cup ${term.replace(/^=/, '')}`, r = suggest(line, parse(line), null, e, old)
      assert.equal(r.settled, null, line)
      for (const o of r.suggest?.options ?? []) { assert(old.byName.has(o.ingredient), line); assert(o.grams > 0, line) }
    }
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

test('an amount that can be read in more than one way gets no suggestion', () => {
  const amounts = ['2 8 oz', '2 or 3 cups', '1-2 T', '1½-2 cups', '11/2 cups', '13 cup', '14 teaspoon', '2 12 cups', '1 1 2 cups', '2 3 tbsp', '2 .5 cups', '1 .25 oz', '1 14 1/2 oz', '2-8 oz packages', '10-12 oz bags',
    '2 half cups', 'two one half cups', '2 spoons of', 'a spoonful of', '1 cup plus 2 tbsp', '1 1/22 cups', '20 25 g', 'two 1 cup scoops']
  for (const amount of amounts) for (const [food, label] of [['flour', 'All-Purpose Flour'], ['kosher salt', 'Salt (Kosher, Diamond Crystal)'], ['shugar', 'Sugar (granulated white)'], ['blackberries', 'Blueberries (fresh or frozen)'], ['coconut', 'Coconut (sweetened, shredded)']]) {
    const line = `${amount} ${food}`, result = parse(line), par = parserView(result, canonical), e = { ...enc(label, 0.99), grams: 100 }
    for (const [shown, model] of [[par.shown ? par : null, null], [par.shown ? par : null, e], [e, e], [null, e]]) assert.deepEqual(suggest(line, result, shown, model, ctx), { suggest: null, settled: null }, line)
  }
  for (const line of ['1 cup', '1/2 cup', '1 1/2 cups', '1-1/2 cups', '1½ cups', '.5 cup', 'half a cup', 'two and a half cups', 'twenty five grams', '12 oz', '12 cups', '13 cups']) assert(plainAmount(line), line)
})
test('plain amounts are left alone', () => {
  for (const line of ['1 1/2 cups flour', '1½ cups flour', '1-1/2 cups flour', '2 14 oz cans condensed milk', 'one 14 oz can condensed milk', '1 cup plus 2 tbsp flour', '12 cups flour', '1.5 cups flour',
    'two cups, no, three cups flour', '1 cup (120 g) flour', 'two and a half cups flour']) assert.equal(ask(line).suggest, null, line)
})

test('a row that does not fit what was said is not settled on', () => {
  for (const line of ['1 cup cooked carrots', '1 cup whole strawberries', '1 cup coconut, not sweetened']) { const r = ask(line); assert.equal(r.suggest, null, line); assert.equal(r.settled, null, line) }
})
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

test('a misspelt unit is not part of the food', () => {
  for (const unit of ['stikz', 'cuup', 'tabelspon', 'teespoon', 'ounzes', 'pownds', 'kilo gramz', 'table spoonz']) {
    for (const of of [' ', ' of ']) {
      for (const food of ['butter', 'flour', 'honey', 'sugar', 'brown sugar', 'oats', 'milk']) {
        const line = `2 ${unit}${of}${food}`
        assert.notEqual(ask(line).suggest?.kind, 'correction', line)
        assert.notEqual(ask(line, { ...enc(food === 'butter' ? 'Butter' : 'Honey', 0.9), unit: 'stick' }).suggest?.kind, 'correction', line)
      }
    }
  }
  assert.deepEqual(unitSlip('2 stikz of butter', units, ctx.index).words, ['stikz'])
  assert.deepEqual(unitSlip('2 kilo gramz flour', units, ctx.index).words, ['kilo', 'gramz'])
  // foods that look like units, and lines that have a unit
  for (const line of ['2 cans', '1 cup cupz', '3 plums sliced', '2 cloves garlic', '1 cup of crean', '2 limes juiced', 'two cedar nuts', "1 hen's egg", 'a ccoa nibs']) assert.equal(unitSlip(line, units, ctx.index), null, line)
  // the food is still corrected
  const line = '2 stikz of buttr', model = { ...enc('Butter', 0.95), quantity: 2, unit: 'stick', grams: 226 }
  const r = suggest(line, parse(line), model, model, ctx)
  assert.equal(r.suggest.phrase, 'buttr'); assert.equal(r.suggest.options[0].label, 'butter')
})
test('a unit that nobody could read is not dropped', () => {
  for (const line of ['2 cuup egs', '2 cuup of bananna']) assert.equal(ask(line).suggest, null, line)
})
test('a misspelt unit is never weighed as an unlike one', () => {
  const model = (food, unit) => ({ ...enc(food, 0.95), shown: false, rawQuantity: 1, rawUnit: unit })
  assert.equal(ask('a poud of buttr', model('Butter', 'teaspoon')).suggest, null)
  assert.deepEqual(grams(ask('a poud of buttr', model('Butter', 'pound'))), [454])
  assert.equal(ask('a teespoon of honey', model('Honey', 'tablespoon')).settled, null)
  assert.equal(ask('a onces of honey', { ...model('Honey', 'ounce'), rawQuantity: 2 }).settled, null)
  const r = ask('a cuup of honey', model('Honey', 'cup'))
  assert.equal(r.suggest, null); assert.equal(Math.round(r.settled.grams), 336)
  assert.equal(ask('a cuup of honey', model('Honey', 'gram')).settled, null)
})
test('a correction adds no word that was not said', () => {
  const name = (phrase, ingredient, text) => properName(phrase, { ingredient, text }, ctx.index)
  assert.equal(name('buttr', 'Butter', 'sweet butter'), 'butter')
  assert.equal(name('hunny', 'Honey', 'pure honey'), 'honey')
  assert.equal(name('butter', 'Butter', 'sweet butter'), null)
  assert.equal(name('sweat butter', 'Butter', 'sweet butter'), 'sweet butter')
  assert.equal(ask('1 cup flor').suggest.options[0].label, 'flour')          // not "00 flour"
  assert.equal(ask('1 cup cup for cup flor').suggest, null)                  // a gluten-free flour
  assert.equal(ask('2 cups gram flor').suggest, null)                        // chickpea flour, or grams?
})
test('corrections', () => {
  for (const [line, ingredient, word, model] of [
    ['1 cup shugar', 'Sugar (granulated white)', 'sugar', enc('Sugar (granulated white)', 0.98)],
    ['1 cup semi leena', 'Semolina Flour', 'semolina', null],            // certain enough without the model
    ['1 cup semi leena', 'Semolina Flour', 'semolina', enc('Nutella', 0.4)],   // and against its guess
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
