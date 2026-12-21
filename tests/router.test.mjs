// Router helpers that decide what the UI credits.
import assert from 'node:assert/strict'
import { sameAnswer } from '../src/router.js'

const par = { ingredient: 'All-Purpose Flour', grams: 30, shown: true }
const enc = { ingredient: 'All-Purpose Flour', grams: 30 }

assert.equal(sameAnswer(enc, par), true, 'same ingredient and grams')
assert.equal(sameAnswer({ ...enc, grams: 30.04 }, par), true, 'same weight to 0.1 g')
assert.equal(sameAnswer({ ...enc, grams: 30.2 }, par), false, 'different weight')
assert.equal(sameAnswer({ ...enc, ingredient: 'Bread Flour' }, par), false, 'different ingredient')
assert.equal(sameAnswer(enc, { ...par, shown: false }), false, 'parser answer not shown')
assert.equal(sameAnswer({ ...enc, grams: null }, par), false, 'model has no weight')
assert.equal(sameAnswer(enc, { ...par, grams: null, ingredient: null }), false, 'parser has no answer')
console.log('router: 7 passed')
