// Merge the free-form round: keep a line only when the writer's label and the
// blind label from the other model agree (same ingredient, same grams within 1%,
// or same quantity and unit). Split by brief so test and calib briefs never
// share a writer prompt with train.
//   node scripts/nl/merge-free.mjs
import { readFileSync, writeFileSync, readdirSync } from 'fs';
import { gramsFor, ROOT } from './label.mjs';

const D = `${ROOT}/data/nl/free`;
const readJsonl = p => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const briefs = JSON.parse(readFileSync(`${D}/briefs.json`, 'utf8'));
const map = JSON.parse(readFileSync(`${D}/blind-map.json`, 'utf8'));
// Second-pass briefs (24..47) for these contexts are held out.
const TEST = new Set(['25', '28', '31', '35', '39', '44']);
const CALIB = new Set(['27', '30', '34', '38', '42', '46']);

const blind = new Map();
for (const f of readdirSync(`${D}/blind`).filter(f => f.startsWith('out-'))) {
  for (const b of readJsonl(`${D}/blind/${f}`)) if (map[b.id]) blind.set(map[b.id], b);
}
const g = r => { try { return gramsFor(r); } catch { return undefined; } };
const near = (a, b) => (a == null && b == null) || (a != null && b != null && Math.abs(a - b) <= Math.max(0.01 * Math.abs(b), 0.002));
const out = { train: [], calib: [], test: [] }, rejects = [];
const stats = {};
for (const b of briefs) {
  const split = TEST.has(b.id) ? 'test' : CALIB.has(b.id) ? 'calib' : 'train';
  readJsonl(`${D}/out/w-${b.id}.jsonl`).forEach((w, i) => {
    const key = `${b.id}-${i}`; const x = blind.get(key);
    if (!x) return; // duplicate input, dropped before labelling
    const s = (stats[b.tag] ??= { n: 0, kept: 0 }); s.n++;
    const L = { ingredient: w.ingredient ?? null, quantity: w.ingredient ? w.quantity : null, unit: w.ingredient ? (w.unit ?? null) : null };
    const B = { ingredient: x.ingredient ?? null, quantity: x.quantity ?? null, unit: x.unit ?? null };
    let ok = L.ingredient === B.ingredient;
    if (ok && L.ingredient) {
      const gl = g(L), gb = g(B);
      const sameGrams = gl != null && gb != null && Math.abs(gl - gb) <= 0.01 * gl;
      ok = sameGrams || (near(B.quantity, L.quantity) && L.unit === B.unit);
      if (gl === undefined) ok = false;
    }
    const row = { id: `f${key}`, input: w.input, ...L, grams: L.ingredient ? g(L) ?? null : null, tags: [b.tag], source: `free-${b.writer}`, split, persona: b.tag };
    if (ok) { out[split].push(row); s.kept++; } else rejects.push({ ...row, blind: x });
  });
}
for (const k of Object.keys(out)) writeFileSync(`${D}/${k}-free.jsonl`, out[k].map(r => JSON.stringify(r)).join('\n') + '\n');
writeFileSync(`${D}/rejects.jsonl`, rejects.map(r => JSON.stringify(r)).join('\n') + '\n');
const tot = Object.values(stats).reduce((a, s) => [a[0] + s.n, a[1] + s.kept], [0, 0]);
console.log(`kept ${tot[1]}/${tot[0]}`, Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.length])));
for (const [t, s] of Object.entries(stats)) console.log(t.padEnd(16), `${s.kept}/${s.n}`, (100 * s.kept / s.n).toFixed(0) + '%');
