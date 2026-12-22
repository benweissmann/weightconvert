// Run the app's full decision path (parser + encoder + router) in Node, using the
// same src/ modules the browser uses, and write eval-nl --preds output.
//   node scripts/nl/app-preds.mjs <labels.jsonl> <model dir> [--pipeline <pipeline-a.js>] > preds.jsonl
// The model dir holds model.onnx (or model.small.onnx), tokenizer.json,
// tokenizer_config.json and labels.json.
import { readFileSync, existsSync } from 'fs'
import { join } from 'path'
import * as ort from 'onnxruntime-node'
import { Tokenizer } from '@huggingface/tokenizers'
import { ROOT, ingredients, units, aliases } from './label.mjs'
import { Encoder } from '../../src/encoder.js'
import { route, gramsFor, unitTable, parserView } from '../../src/router.js'
import { suggest, spellingIndex } from '../../src/suggest.js'

const args = process.argv.slice(2)
const pipeline = args.includes('--pipeline') ? args[args.indexOf('--pipeline') + 1] : ROOT + '/src/pipeline-a.js'
const { loadData, parse } = await import(pipeline)
loadData(ingredients, units, aliases)
const [labelsPath, dir] = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--pipeline')
const read = f => JSON.parse(readFileSync(join(dir, f), 'utf8'))
const modelFile = ['model.small.onnx', 'model.onnx'].map(f => join(dir, f)).find(existsSync)
const encoder = new Encoder(ort, await ort.InferenceSession.create(modelFile),
  new Tokenizer(read('tokenizer.json'), read('tokenizer_config.json')), read('labels.json'))
const unitsBy = unitTable(units)
const byName = new Map(ingredients.map(i => [i.name, i]))
const ctx = { byName, units, unitsByCanonical: unitsBy, index: spellingIndex(ingredients, aliases) }
const canon = new Map(Object.entries(units.lookup).map(([k, u]) => [k, u.canonical]))

for (const line of readFileSync(labelsPath, 'utf8').split('\n').filter(Boolean)) {
  const row = JSON.parse(line)
  const r = parse(row.input)
  const par = parserView(r, u => canon.get(u) ?? u)
  const enc = await encoder.predict(row.input)
  enc.grams = gramsFor(byName.get(enc.ingredient), enc.quantity, enc.unit, unitsBy, row.input)
  const d = route(row.input, enc, par)
  const pick = d.choice === 'enc' ? enc : d.choice === 'par' ? par : null
  const options = suggest(row.input, r, pick, enc, ctx).suggest?.options.map(o => o.grams)
  console.log(JSON.stringify({ id: row.id, input: row.input, ingredient: pick?.ingredient ?? null, quantity: pick?.quantity ?? null,
    unit: pick?.unit ?? null, shown: pick != null, source: d.choice, options, conf: Number(d.prob.toFixed(5)) }))
}
