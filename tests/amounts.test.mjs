// Amounts that can be read in more than one way: which readings are offered, and when no weight is shown.
import assert from 'node:assert/strict'
import { ingredients, units, aliases, byName } from '../scripts/nl/label.mjs'
import { loadData, parse } from '../src/pipeline-a.js'
import { unitTable } from '../src/router.js'
import { unclearAmount, weighed } from '../src/amounts.js'

loadData(ingredients, units, aliases)
const ctx = { byName, unitsByCanonical: unitTable(units) }
let n = 0
// kind, the readings as listed, and their weights as sugar
const check = (line, kind, labels, ounces) => {
  const a = unclearAmount(line, units)
  assert.equal(a?.kind ?? null, kind, line)
  if (labels) assert.deepEqual(a.options.map(o => o.label), labels, line)
  if (ounces) assert.deepEqual(a.options.map(o => +o.quantity.toFixed(3)), ounces, line)
  if (a) {
    // the plain line is read by the parser as the reading it was written for
    const r = parse(a.line)
    assert.ok(Math.abs(r.quantity - a.plain.quantity) < 0.001, `${line}: ${a.line} read as ${r.quantity}`)
    assert.equal(units.lookup[r.unit]?.canonical, a.plain.unit, a.line)
  }
  n++
}

// slips
check('11/2 cups flour', 'slip', ['1½ cups', '11/2 cups, as typed'], [1.5, 5.5])
check('flour 21/4 tsp', 'slip', ['2¼ tsp', '21/4 tsp, as typed'])
check('sugar 13 cup', 'slip')
check('13 cup sugar', 'slip', ['⅓ cup', '13 cup, as typed'], [0.333, 13])
check('2 12 cups flour', 'slip', ['2½ cups', '12 cups'], [2.5, 12])
// several readings, one clearly likeliest
check('2 or 3 cups milk', 'several', ['2 to 3 cups', '2 cups', '3 cups'], [2.5, 2, 3])
check('one quarter to one third cup sugar', 'several', ['¼ to ⅓ cup', '¼ cup', '⅓ cup'])
check('two to three T honey', 'several', ['2 to 3 tbsp', '2 tbsp', '3 tbsp'])
check('about 1/2–3/4 cup sugar', 'several', ['½ to ¾ cup', '½ cup', '¾ cup'], [0.625, 0.5, 0.75])
check('8-10 oz bag of chocolate chips', 'several', ['8 to 10 oz', '8 oz', '10 oz'])
check('2 8 oz cream cheese', 'several', ['2 × 8 oz', '8 oz'], [16, 8])
check('2 half cups milk', 'several', ['2 × ½ cup', '2½ cups'], [1, 2.5])
check('2 spoons of honey', 'several', ['2 tbsp', '2 tsp'])
check('a spoonful of honey', 'several', ['1 tbsp', '1 tsp'])
// no reading clearly likeliest: held
check('10 12 oz chocolate chips', 'hold', ['10 to 12 oz', '10 × 12 oz', '12 oz'], [11, 120, 12])
check('1 .25 oz active dry yeast', 'hold', ['1 × ¼ oz', '1¼ oz'], [0.25, 1.25])
check('2-8 oz packages cream cheese', 'hold', ['2 × 8 oz', '2 to 8 oz'], [16, 5])
check('8-10 oz packages of cream cheese', 'hold', ['8 to 10 oz', '8 × 10 oz'])
check('12 cup flour', 'hold', ['½ cup', '12 cup, as typed'])
check('1-12 cup sugar', 'hold', ['1½ cups', '1 to 12 cups'], [1.5, 6.5])
check('2 to 8 oz packages cream cheese', 'hold', ['2 × 8 oz', '2 to 8 oz'])
check('2 12 oz butter', 'hold', ['2 × 12 oz', '2½ oz'])
check('10 30 g butter', 'hold', ['10 to 30 g', '10 × 30 g', '30 g'], [20, 300, 30])
check('1-5 lb bag flour', 'hold', ['1 × 5 lb', '1 to 5 lb'])
check('2-400 ml cans coconut milk', 'hold')
check('1-1.25 oz packet yeast', 'hold')
check('1/2 to 34 cup sugar', 'hold')
check('1 to 14 teaspoon salt', 'hold')
check('1 5 g salt', 'hold', ['1 × 5 g', '1½ g'], [5, 1.5])
check('2 75 oz butter', 'hold', ['2 × 75 oz', '2¾ oz'])
check('1 500 g flour', 'hold', ['1 × 500 g', '1500 g'], [500, 1500])
check('14 tsp salt', 'hold'); check('34 c milk', 'hold')
// clear amounts, and amounts we have no pattern for
for (const line of ['1 1/2 cups flour', '1-1/2 cups flour', '2½ cups milk', 'two and a half cups milk', '12 cups flour', '14 cups flour', '12 tbsp butter',
  '14 tablespoons butter', 'one half cup milk', '3 quarter cups milk', '2 8 oz packages cream cheese', '1 14.5 oz can pumpkin', '2 (8 oz) packages cream cheese',
  '2 or 3 eggs', '3-2 cups flour', '0-1 cup milk', '2 cups flour 3 eggs', '1 cup (120 g) flour', '2 cups plus 1 tbsp sugar', 'T55 450g', '1 2 cups flour',
  // numbers and words that belong to something else
  'milk 2 half cup', 'chocolate 70 - 100 g', 'flour number two - 3 cups', 'butter 100-150 g', 'flour 2 to 3 cups', 'flour no 1 12 cups', 'flour type 1 34 cup', 'a spoon and a half of sugar', 'flour type 55 500 g', 'T 55 500 g flour', 'flour T 55 500 g', 'chocolate 70 200 g', '55 500 g flour', '1 050 g flour', '2 spoons (tsp) salt',
  '1 to 11/2 cups flour', '1-2 cups plus a tablespoon flour', '2-3 cups and a half of flour', 'half a spoon of honey', 'half of 1 8 oz cream cheese',
  '1 0.25 oz envelope active dry yeast', '6 8 oz glasses milk', 'one third cup milk',
  '2 tea spoons salt', '2 heaping spoons sugar', 'flour', '', '2 cups']) check(line, null)

// readings of the same weight are one, and one without a weight is not offered
const sizes = (line, food) => weighed(unclearAmount(line, units).options, food, ctx).map(o => Math.round(o.grams))
assert.deepEqual(sizes('1 8 oz cream cheese', 'Cream cheese'), [227])
assert.deepEqual(sizes('2 or 3 cups milk', 'Milk (fresh)'), [568, 454, 681])
assert.deepEqual(sizes('11/2 cups flour', 'not a food'), [])
console.log(`amounts: ${n + 3} passed`)
