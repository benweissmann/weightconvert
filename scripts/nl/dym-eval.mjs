// Score "did you mean" on data/dym lines: what the app shows, with src/suggest.js on top of parser + model + router.
//   node scripts/nl/dym-eval.mjs <lines.jsonl> <model dir | none> [--list] [--features out.jsonl]
// Definitions (a weight is right within 5%):
//   clear, correction   right: the weight shown is right.  asked: a suggestion came with it.
//   which food/amount   (ambiguous lines) asked: a suggestion came up.  first: its first option is one both labellers gave.
//                       covered: share of the readings both labellers gave that are among the options.
//   none                quiet: no weight shown at all.
import { readFileSync, writeFileSync, existsSync } from 'fs'
import { join } from 'path'
import * as ort from 'onnxruntime-node'
import { Tokenizer } from '@huggingface/tokenizers'
import { ingredients, units, aliases, byName } from './label.mjs'
import { loadData, parse } from '../../src/pipeline-a.js'
import { Encoder } from '../../src/encoder.js'
import { route, gramsFor, unitTable, parserView } from '../../src/router.js'
import { suggest, spellingIndex, bestCorrection, correctionFeatures, foodWords } from '../../src/suggest.js'

const args = process.argv.slice(2)
const featOut = args.includes('--features') ? args[args.indexOf('--features') + 1] : null
const [file, dir] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--features')
loadData(ingredients, units, aliases)
const unitsBy = unitTable(units)
const ctx = { byName, units, unitsByCanonical: unitsBy, index: spellingIndex(ingredients, aliases) }
let encoder = null
if (dir !== 'none') {
  const read = f => JSON.parse(readFileSync(join(dir, f), 'utf8'))
  const model = ['model.small.onnx', 'model.onnx'].map(f => join(dir, f)).find(existsSync)
  encoder = new Encoder(ort, await ort.InferenceSession.create(model), new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json')), read('labels.json'))
}
const near = (a, b) => a != null && b != null && Math.abs(a - b) <= 0.05 * Math.max(a, b)
const S = {}, features = [], list = []
const bump = (k, f, by = 1) => { S[k] ??= { n: 0 }; S[k][f] = (S[k][f] ?? 0) + by }
for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
  const row = JSON.parse(line)
  row.kind ??= row.ingredient ? 'clear' : 'none'
  row.readings ??= row.ingredient ? [{ ingredient: row.ingredient, grams: row.grams }] : []
  const result = parse(row.input)
  const par = parserView(result, u => units.lookup[u]?.canonical ?? u)
  let enc = null, shown = par.shown ? par : null
  if (encoder) {
    enc = await encoder.predict(row.input)
    enc.grams = gramsFor(byName.get(enc.ingredient), enc.quantity, enc.unit, unitsBy, row.input)
    const d = route(row.input, enc, par)
    shown = d.choice === 'enc' ? enc : d.choice === 'par' ? par : null
  }
  const before = shown?.grams ?? null
  const r = suggest(row.input, result, shown, enc, ctx)
  const s = r.suggest, grams = s ? s.options[0].grams : r.settled?.grams ?? before
  if (featOut) {
    const c = bestCorrection(foodWords(row.input, units), enc, ctx.index)
    if (c && c.spelling < 1 && row.kind !== 'ambiguous') features.push({ id: row.id, input: row.input, x: correctionFeatures(c), shown: !!shown, y: +(row.readings.some(w => w.ingredient === c.ingredient || (byName.get(w.ingredient).gPerMl && Math.abs(byName.get(w.ingredient).gPerMl / byName.get(c.ingredient).gPerMl - 1) < 0.05 && w.ingredient.split(' ')[0] === c.ingredient.split(' ')[0]))), guess: c.ingredient })
  }
  // Readings of one food differ in the amount; suggest.js does not ask about those.
  const both = row.readings.filter(w => w.both)
  const k = row.kind !== 'ambiguous' ? row.kind : new Set((both.length ? both : row.readings).map(w => w.ingredient)).size > 1 ? 'which food' : 'which amount'
  bump(k, 'n')
  let note = ''
  if (k === 'none') { bump(k, 'quiet', +(grams == null)); bump(k, 'quiet before', +(before == null)); note = grams == null ? 'ok' : 'BAD' }
  else if (row.kind === 'ambiguous') {
    const hit = s ? both.filter(w => s.options.some(o => near(o.grams, w.grams))) : []
    bump(k, 'asked', +!!s); bump(k, 'first', +(s != null && both.some(w => near(w.grams, grams)))); bump(k, 'covered', hit.length / Math.max(1, both.length))
    bump(k, 'nothing shown', +(grams == null))
    bump(k, 'wrong lead', +(grams != null && !row.readings.some(w => near(w.grams, grams))))
    note = !s ? 'NOT ASKED' : hit.length === both.length ? 'ok' : 'partial'
  } else {
    const ok = near(grams, row.readings[0].grams)
    bump(k, 'right', +ok); bump(k, 'right before', +near(before, row.readings[0].grams)); bump(k, 'asked', +!!s)
    bump(k, 'broken (right before, wrong now)', +(near(before, row.readings[0].grams) && !ok))
    bump(k, 'nothing before, wrong now', +(before == null && grams != null && !ok))
    bump(k, 'wrong', +(grams != null && !ok)); bump(k, 'wrong before', +(before != null && !near(before, row.readings[0].grams)))
    note = ok ? (s ? 'ok asked' : 'ok') : grams == null ? 'NOTHING' : near(before, row.readings[0].grams) ? 'BROKEN' : before == null ? 'NEWWRONG' : 'WRONG'
  }
  if (note !== 'ok') list.push(`${k.padEnd(10)} ${note.padEnd(9)} [${row.input}] → ${s ? s.kind + ': ' + s.options.map(o => `${o.label} ${o.grams}`).join(' | ') : grams ?? '-'}   want ${row.readings.map(w => `${w.ingredient.slice(0, 30)} ${w.grams}`).join(' | ') || '-'}`)
}
if (args.includes('--list')) console.log(list.sort().join('\n'))
for (const [k, s] of Object.entries(S)) console.log(k.padEnd(12), `n=${s.n}`, Object.entries(s).filter(([f]) => f !== 'n').map(([f, v]) => `${f} ${(100 * v / s.n).toFixed(1)}%`).join('  '))
if (featOut) writeFileSync(featOut, features.map(f => JSON.stringify(f)).join('\n') + '\n')
