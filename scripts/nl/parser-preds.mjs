// Write Pipeline A predictions for a labels file in eval-nl --preds format,
// with the extra fields the router uses (see parserView in src/router.js).
//   node scripts/nl/parser-preds.mjs data/nl/calib-synth.jsonl [--pipeline <pipeline-a.js>] > parser-calib.jsonl
import { readFileSync } from 'fs';
import { ROOT, ingredients, units, aliases } from './label.mjs';
import { parserView } from '../../src/router.js';
const args = process.argv.slice(2);
const pipeline = args.includes('--pipeline') ? args[args.indexOf('--pipeline') + 1] : ROOT + '/src/pipeline-a.js';
const { loadData, parse } = await import(pipeline);
loadData(ingredients, units, aliases);
const unitCanon = new Map(Object.entries(units.lookup).map(([k, u]) => [k, u.canonical]));
for (const line of readFileSync(args[0], 'utf8').split('\n').filter(Boolean)) {
  const row = JSON.parse(line);
  const v = parserView(parse(row.input), u => unitCanon.get(u) ?? u);
  console.log(JSON.stringify({ id: row.id, input: row.input, ...v }));
}
