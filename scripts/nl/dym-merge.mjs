// Merge the did-you-mean lines with their blind second labels.
//   node scripts/nl/dym-merge.mjs   → data/dym/dev.jsonl, data/dym/test.jsonl, data/dym/disputed.jsonl
// A line is kept when both labellers agree on what should happen: the same kind, and for one-reading lines the
// same weight. "clear" and "correction" with the same weight are both kept, marked soft: whether a slip deserves
// a "did you mean" is a matter of taste, what it means is not. For ambiguous lines `readings` is the writer's
// list plus the labeller's, and `both` marks the ones both gave.
import { readFileSync, writeFileSync } from 'fs'
import { gramsFor, ROOT } from './label.mjs'

const D = `${ROOT}/data/dym`
const jsonl = p => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l))
const briefs = JSON.parse(readFileSync(`${D}/briefs.json`, 'utf8'))
const map = JSON.parse(readFileSync(`${D}/blind-map.json`, 'utf8'))
const blind = new Map()
for (const f of ['fable-0', 'fable-1', 'fable-2', 'opus-0', 'opus-1']) for (const b of jsonl(`${D}/blind/out-${f}.jsonl`)) blind.set(map[b.id], b)
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 0.02 * Math.max(a, b)
const withGrams = rs => rs.map(r => ({ ingredient: r.ingredient, quantity: r.quantity, unit: r.unit ?? null, grams: gramsFor(r) }))

const out = { dev: [], test: [], disputed: [] }
const table = {}
for (const b of briefs) jsonl(`${D}/out/w-${b.id}.jsonl`).forEach((w, i) => {
  const id = `${b.id}-${i}`, x = blind.get(id)
  const W = withGrams(w.readings), X = withGrams(x.readings)
  table[`${w.kind} / ${x.kind}`] = (table[`${w.kind} / ${x.kind}`] ?? 0) + 1
  const single = k => k === 'clear' || k === 'correction'
  let row = null
  if (single(w.kind) && single(x.kind)) {
    if (near(W[0]?.grams, X[0]?.grams)) row = { kind: w.kind, soft: w.kind !== x.kind || undefined, readings: [W[0]] }
  } else if (w.kind === x.kind) {
    const readings = W.map(r => ({ ...r, both: X.some(y => near(y.grams, r.grams)) }))
    for (const y of X) if (!W.some(r => near(y.grams, r.grams))) readings.push({ ...y, both: false })
    row = { kind: w.kind, readings }
  }
  if (row) out[b.split].push({ id, input: w.input, ...row, writer: b.writer })
  else out.disputed.push({ id, input: w.input, split: b.split, writer: { kind: w.kind, readings: W }, labeller: { kind: x.kind, readings: X } })
})
// a line that also occurs in dev is not held out
const inDev = new Set(out.dev.map(r => r.input.toLowerCase()))
out.test = out.test.filter(r => !inDev.has(r.input.toLowerCase()))
for (const k of Object.keys(out)) writeFileSync(`${D}/${k}.jsonl`, out[k].map(r => JSON.stringify(r)).join('\n') + '\n')
const count = rs => rs.reduce((m, r) => (m[r.kind + (r.soft ? ' (soft)' : '')] = (m[r.kind + (r.soft ? ' (soft)' : '')] ?? 0) + 1, m), {})
console.log('dev', out.dev.length, count(out.dev), '\ntest', out.test.length, count(out.test), '\ndisputed', out.disputed.length, '\n(writer / labeller)', table)
