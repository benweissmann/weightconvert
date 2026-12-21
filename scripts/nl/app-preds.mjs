// Run the app's full decision path (parser + encoder + router) in Node, using the
// same src/ modules the browser uses, and write eval-nl --preds output.
//   node scripts/nl/app-preds.mjs <labels.jsonl> <model dir> > preds.jsonl
// The model dir holds model.onnx (or model.small.onnx), tokenizer.json,
// tokenizer_config.json and labels.json.
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import * as ort from 'onnxruntime-node'
import { Tokenizer } from '@huggingface/tokenizers'
import { ROOT, ingredients, units, aliases } from './label.mjs'
import { Encoder } from '../../src/encoder.js'
import { route, gramsFor, unitTable, suggestions } from '../../src/router.js'

const { loadData, parse } = await import(ROOT + '/src/pipeline-a.js')
loadData(ingredients, units, aliases)
const [labelsPath, dir] = process.argv.slice(2)
const read = f => JSON.parse(readFileSync(join(dir, f), 'utf8'))
const modelFile = ['model.small.onnx', 'model.onnx'].map(f => join(dir, f)).find(existsSync)
const encoder = new Encoder(ort, await ort.InferenceSession.create(modelFile),
  new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json')), read('labels.json'))
const unitsBy = unitTable(units)
const byName = new Map(ingredients.map(i => [i.name, i]))
const canon = new Map(Object.entries(units.lookup).map(([k, u]) => [k, u.canonical]))

for (const line of readFileSync(labelsPath, 'utf8').split('\n').filter(Boolean)) {
  const row = JSON.parse(line)
  const r = parse(row.input)
  const par = { ingredient: r.ingredient ?? null, grams: r.grams ?? null, shown: r.grams != null && r.confidence >= 0.15,
                conf: r.confidence ?? 0, steps: (r.debug?.normalizeSteps ?? []).length,
                quantity: r.quantity ?? null, unit: r.unit == null ? null : (canon.get(r.unit) ?? r.unit) }
  const enc = await encoder.predict(row.input)
  enc.grams = gramsFor(byName.get(enc.ingredient), enc.quantity, enc.unit, unitsBy)
  const d = route(row.input, enc, par)
  const pick = d.choice === 'enc' ? enc : d.choice === 'par' ? par : null
  const options = d.choice === 'ask' ? suggestions(enc, par, d, byName, unitsBy).map(o => o.grams) : undefined
  console.log(JSON.stringify({ id: row.id, input: row.input, ingredient: pick?.ingredient ?? null, quantity: pick?.quantity ?? null,
    unit: pick?.unit ?? null, shown: pick != null, source: d.choice, options, conf: Number(d.prob.toFixed(5)) }))
}
