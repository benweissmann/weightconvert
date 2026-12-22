// The browser router must compute the same features as train/router.py, or its
// decisions drift from the calibration. Fixture: train/router_fixture.py.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { featureMap, route } from '../src/router.js'

const fixture = JSON.parse(readFileSync(new URL('./fixtures/router-features.json', import.meta.url), 'utf8'))

test('router features match train/router.py', () => {
  for (const c of fixture.cases) {
    const f = featureMap(c.input, c.enc, c.par)
    fixture.features.forEach((k, i) => {
      assert.ok(Math.abs(f[k] - c.x[i]) < 1e-6, `${k} differs for ${JSON.stringify(c.input)}: js ${f[k]} py ${c.x[i]}`)
    })
  }
})

test('a parser without signals never lets the model answer', () => {
  for (const c of fixture.cases) {
    const par = { ...c.par, signals: null }
    const d = route(c.input, { ...c.enc, shown: true, grams: 100 }, par)
    assert.notEqual(d.choice, 'enc')
  }
})
