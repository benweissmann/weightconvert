// Write Pipeline A predictions for a labels file in eval-nl --preds format,
// with the extra fields the router uses.
//   node scripts/nl/parser-preds.mjs data/nl/calib-synth.jsonl > parser-calib.jsonl
import { readFileSync } from 'fs';
import { ROOT, ingredients, units, aliases } from './label.mjs';
const { loadData, parse } = await import(ROOT + '/src/pipeline-a.js');
loadData(ingredients, units, aliases);
const unitCanon = new Map(Object.entries(units.lookup).map(([k, u]) => [k, u.canonical]));
for (const line of readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean)) {
  const row = JSON.parse(line);
  const r = parse(row.input);
  const shown = r.grams != null && r.confidence >= 0.15;
  console.log(JSON.stringify({
    id: row.id, input: row.input, ingredient: r.ingredient ?? null, quantity: r.quantity ?? null,
    unit: r.unit == null ? null : (unitCanon.get(r.unit) ?? r.unit), grams: r.grams ?? null,
    shown, conf: r.confidence ?? 0, steps: (r.debug?.normalizeSteps ?? []).length,
  }));
}
