// Merge generated utterances with their scenario labels and the blind labels.
// Keeps a row only when the blind label agrees with the code-assigned label.
//
//   node scripts/nl/merge.mjs --scenarios <scen.jsonl> --gen <gen*.jsonl,...> --blind <out*.jsonl,...> --map <blind-map.json> --out <kept.jsonl> --rejects <rejects.jsonl> --source <name>
import { readFileSync, writeFileSync } from 'fs';
import { gramsFor } from './label.mjs';

const args = process.argv.slice(2);
const arg = k => args[args.indexOf(k) + 1];
const readJsonl = p => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const list = k => arg(k).split(',');

const scen = new Map(readJsonl(arg('--scenarios')).map(s => [s.id, s]));
const map = JSON.parse(readFileSync(arg('--map'), 'utf8'));
const gen = new Map();
const sourceOf = {};
for (const f of list('--gen')) {
  const src = f.match(/gen-(\d+)/)?.[1];
  for (const g of readJsonl(f)) { gen.set(`${g.id}|${g.variant}`, g); sourceOf[`${g.id}|${g.variant}`] = src; }
}
const sources = JSON.parse(arg('--source') ?? '{}');
const blind = new Map();
for (const f of list('--blind')) for (const b of readJsonl(f)) { const [id, v] = map[b.id]; blind.set(`${id}|${v}`, b); }

const near = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) <= Math.max(0.01 * Math.abs(b), 0.002));
const kept = [], rejects = [];
for (const [key, g] of gen) {
  const s = scen.get(g.id); const b = blind.get(key);
  if (!s || !b) { rejects.push({ key, reason: 'missing' }); continue; }
  const L = s.label;
  const agreeIng = (b.ingredient ?? null) === (L.ingredient ?? null);
  // Same amount expressed in another unit ("3 teaspoons" vs "1 tablespoon") counts as agreement.
  let sameGrams = false;
  try { const gb = gramsFor({ ...b, ingredient: L.ingredient }); const gl = gramsFor(L); sameGrams = gb != null && gl != null && Math.abs(gb - gl) <= 0.01 * gl; } catch {}
  const agreeQty = L.ingredient == null || sameGrams || near(b.quantity, L.quantity);
  const agreeUnit = L.ingredient == null || sameGrams || (b.unit ?? null) === (L.unit ?? null);
  const row = {
    id: `${g.id}${g.variant}`, input: g.input, quantity: L.quantity, unit: L.unit, ingredient: L.ingredient,
    grams: gramsFor(L), tags: s.phenomena, source: sources[sourceOf[key]] ?? 'synthetic', split: s.split, persona: s.persona,
  };
  if (agreeIng && agreeQty && agreeUnit) kept.push(row);
  else rejects.push({ ...row, blind: { ingredient: b.ingredient, quantity: b.quantity, unit: b.unit, note: b.note }, why: [!agreeIng && 'ingredient', !agreeQty && 'quantity', !agreeUnit && 'unit'].filter(Boolean) });
}
writeFileSync(arg('--out'), kept.map(r => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(arg('--rejects'), rejects.map(r => JSON.stringify(r)).join('\n') + '\n');
const by = {};
for (const r of rejects) for (const w of r.why ?? ['missing']) by[w] = (by[w] ?? 0) + 1;
console.log(`kept ${kept.length}/${gen.size} (${(100 * kept.length / gen.size).toFixed(1)}%); rejects by slot:`, by);
