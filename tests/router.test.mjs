// Router helpers that decide what the UI credits.
import assert from 'node:assert/strict'
import { gramsFor, sameAnswer } from '../src/router.js'

const par = { ingredient: 'All-Purpose Flour', grams: 30, shown: true }
const enc = { ingredient: 'All-Purpose Flour', grams: 30 }

assert.equal(sameAnswer(enc, par), true, 'same ingredient and grams')
assert.equal(sameAnswer({ ...enc, grams: 30.04 }, par), true, 'same weight to 0.1 g')
assert.equal(sameAnswer({ ...enc, grams: 30.2 }, par), false, 'different weight')
assert.equal(sameAnswer({ ...enc, ingredient: 'Bread Flour' }, par), false, 'different ingredient')
assert.equal(sameAnswer(enc, { ...par, shown: false }), false, 'parser answer not shown')
assert.equal(sameAnswer({ ...enc, grams: null }, par), false, 'model has no weight')
assert.equal(sameAnswer(enc, { ...par, grams: null, ingredient: null }), false, 'parser has no answer')
// A count of garlic cloves is not a count of heads, whoever read the line.
const garlic = { name: 'Garlic (cloves, in skin for roasting)', perItem: true, gramsEach: 113 }
assert.equal(gramsFor(garlic, 3, null, {}, '3 cloves garlic'), null, 'cloves are not heads')
assert.equal(gramsFor(garlic, 2, null, {}, '2 heads of garlic, cloves separated'), 226, 'heads are')
for (const line of ['3 cloves of garlic from one head', '2 cloves from a head of garlic', '3 cloves garlic bulb', 'garlic bulb, 3 cloves', '2 garlic']) {
  assert.equal(gramsFor(garlic, 3, null, {}, line), null, line)
}
console.log('router: 14 passed')
