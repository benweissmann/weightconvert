// Natural-language eval harness.
//
// Scores Pipeline A (default) or a predictions file against any labelled JSONL
// with rows {input, quantity, unit, ingredient, grams, tags?}.
//
//   node scripts/nl/eval-nl.mjs data/nl/dev-voice.jsonl
//   node scripts/nl/eval-nl.mjs data/eval.jsonl --preds preds.jsonl   # {input|id, ingredient, quantity, unit, shown?}
//   node scripts/nl/eval-nl.mjs data/eval.jsonl --json                # machine-readable summary
//
// Metrics (see docs/NL_EVAL.md):
//   grams      grams within ±5% of the label (or correctly no answer for out-of-db rows)
//   ingredient / quantity / unit   per-slot exact match
//   conf-wrong a wrong answer that would be SHOWN as the main result (the number we drive to 0)
//   abstain    share of should-not-answer rows that got no shown answer
import { readFileSync } from 'fs';
import { loadData, parse } from '../../src/pipeline-a.js';
import { ingredients, units, aliases, gramsFor } from './label.mjs';
const normUnit = u => (u == null || u === 'each' ? null : u);  // 'each' = count of whole items

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const predsPath = args.includes('--preds') ? args[args.indexOf('--preds') + 1] : null;
const asJson = args.includes('--json');
if (!file) { console.error('usage: eval-nl.mjs <labels.jsonl> [--preds preds.jsonl] [--json]'); process.exit(1); }

const TOL = 0.05;
// Mirrors main.js: a deterministic result is shown when it has grams and confidence >= 0.15.
const SHOW_THRESHOLD = 0.15;

const readJsonl = p => readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const rows = readJsonl(file);

loadData(ingredients, units, aliases);

let preds = null;
if (predsPath) {
  preds = new Map();
  for (const p of readJsonl(predsPath)) preds.set(p.id ?? p.input, p);
}

function predict(row) {
  if (preds) {
    const p = preds.get(row.id ?? row.input) ?? preds.get(row.input);
    if (!p) return { ingredient: null, quantity: null, unit: null, grams: null, shown: false };
    let grams = p.grams;
    if (grams === undefined) { try { grams = gramsFor(p); } catch { grams = null; } }
    return { ...p, grams, shown: p.shown ?? grams != null };
  }
  const r = parse(row.input);
  return { ingredient: r.ingredient, quantity: r.quantity, unit: r.unit, grams: r.grams,
           shown: r.grams != null && r.confidence >= SHOW_THRESHOLD };
}

const near = (a, b) => a != null && b != null && Math.abs(a - b) <= Math.max(Math.abs(b) * TOL, 1e-9);

function score(row, p) {
  const shouldAbstain = row.grams == null;
  const gramsOk = shouldAbstain ? !p.shown : (p.shown && near(p.grams, row.grams));
  return {
    gramsOk,
    ingOk: p.ingredient === row.ingredient,
    qtyOk: row.quantity == null ? p.quantity == null : near(p.quantity, row.quantity),
    unitOk: normUnit(p.unit) === normUnit(row.unit),
    confWrong: p.shown && !gramsOk,
    shouldAbstain,
    abstained: !p.shown,
  };
}

const groups = new Map();
const add = (key, s) => {
  if (!groups.has(key)) groups.set(key, { n: 0, grams: 0, ing: 0, qty: 0, unit: 0, confWrong: 0, abstainN: 0, abstainOk: 0 });
  const g = groups.get(key);
  g.n++; g.grams += s.gramsOk; g.ing += s.ingOk; g.qty += s.qtyOk; g.unit += s.unitOk; g.confWrong += s.confWrong;
  if (s.shouldAbstain) { g.abstainN++; g.abstainOk += s.abstained; }
};

const failures = [];
for (const row of rows) {
  const p = predict(row);
  const s = score(row, p);
  add('ALL', s);
  for (const t of row.tags ?? []) add(t, s);
  if (!s.gramsOk) failures.push({ input: row.input, expected: [row.quantity, row.unit, row.ingredient, row.grams], got: [p.quantity, p.unit, p.ingredient, p.grams, p.shown ? 'shown' : 'hidden'] });
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(1) : '—');
const summary = [...groups].map(([k, g]) => ({
  slice: k, n: g.n, grams: pct(g.grams, g.n), ingredient: pct(g.ing, g.n), quantity: pct(g.qty, g.n), unit: pct(g.unit, g.n),
  confWrong: pct(g.confWrong, g.n), abstain: g.abstainN ? pct(g.abstainOk, g.abstainN) : '—',
}));

if (asJson) {
  console.log(JSON.stringify({ file, preds: predsPath, summary }, null, 2));
} else {
  console.log(`\n${file}${predsPath ? `  (preds: ${predsPath})` : '  (Pipeline A)'}`);
  console.table(summary);
  if (failures.length) {
    console.log(`\nFirst ${Math.min(15, failures.length)} of ${failures.length} failures [qty, unit, ingredient, grams]:`);
    for (const f of failures.slice(0, 15)) console.log(`  "${f.input}"\n    want ${JSON.stringify(f.expected)}\n    got  ${JSON.stringify(f.got)}`);
  }
}
