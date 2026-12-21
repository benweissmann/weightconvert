// Assemble the final natural-language datasets from merged synthetic batches.
//   node scripts/nl/assemble.mjs [--cap 0.03]
// Writes data/nl/train-synth.jsonl (model training), data/nl/calib-synth.jsonl
// (router calibration) and data/nl/test-synth.jsonl (held out; never tune on it).
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { ROOT, byName } from './label.mjs';

const args = process.argv.slice(2);
const cap = Number(args.includes('--cap') ? args[args.indexOf('--cap') + 1] : 0.03);
const CALIB_FRACTION = 0.15;
const SOURCES = ['data/nl/pilot/kept.jsonl', 'data/nl/full/kept-b1.jsonl', 'data/nl/full/kept-b2.jsonl', 'data/nl/full/kept-b3.jsonl', 'data/nl/full/kept-b4.jsonl'];

const readJsonl = f => readFileSync(join(ROOT, f), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const key = s => s.toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();
const unit01 = s => parseInt(createHash('sha1').update(s).digest('hex').slice(0, 8), 16) / 0xffffffff;
const scenarioId = id => id.replace(/[ab]$/, '');

const rows = SOURCES.flatMap(readJsonl);
// Free-form round (scripts/nl/merge-free.mjs): its splits are fixed by brief, so
// calib and test briefs never share a writer prompt with train. Its test rows
// stay in data/nl/free/test-free.jsonl and are only used here to block duplicates.
const FREE = ['train', 'calib', 'test'].flatMap(s => readJsonl(`data/nl/free/${s}-free.jsonl`));
rows.push(...FREE);
const isFree = r => r.source?.startsWith('free-');

// Typed inputs (the original generated training set, data/training.jsonl) so the
// models also learn abbreviations like "t", "T", "tbs", "c". data/eval.jsonl stays
// the typed test set: any training row whose input also appears there is dropped.
const evalInputs = new Set(readJsonl('data/eval.jsonl').map(r => key(r.input)));
// Near-duplicates too: the typed generator reuses templates, so "2 cups flour" in
// training and "3 cups flour" in eval only differ by the number.
const template = s => key(s).replace(/[0-9/.]+/g, '#').replace(/\s+/g, ' ').trim();
const evalTemplates = new Set(readJsonl('data/eval.jsonl').map(r => template(r.input)));
let typedDropped = 0;
readJsonl('data/training.jsonl').forEach((r, i) => {
  if (evalInputs.has(key(r.input)) || evalTemplates.has(template(r.input))) { typedDropped++; return; }
  if (r.ingredient != null && !byName.has(r.ingredient)) return;  // stale names from an older database
  rows.push({ id: `t-${i}`, input: r.input, quantity: r.quantity, unit: r.unit === 'each' ? null : r.unit, ingredient: r.ingredient,  // unit null = count of whole items
              grams: r.grams, tags: ['typed'], source: 'typed-v1', split: 'train' });
});
// Test rows win duplicates so no held-out utterance also appears in training.
rows.sort((a, b) => (a.split === 'test' ? 0 : 1) - (b.split === 'test' ? 0 : 1));
const seen = new Set();
const unique = [];
let dupes = 0;
for (const r of rows) {
  const k = key(r.input);
  if (seen.has(k)) { dupes++; continue; }
  seen.add(k); unique.push(r);
}

const test = unique.filter(r => r.split === 'test' && !isFree(r));
const pool = unique.filter(r => r.split !== 'test' && !evalTemplates.has(template(r.input)));

// Cap any one ingredient's share of the training pool (deterministic by hash).
const limit = Math.ceil(cap * pool.length);
const byIng = new Map();
for (const r of pool) { const k = r.ingredient ?? '(none)'; if (!byIng.has(k)) byIng.set(k, []); byIng.get(k).push(r); }
const capped = [];
let dropped = 0;
for (const [k, list] of byIng) {
  list.sort((a, b) => (isFree(b) - isFree(a)) || (unit01(a.id) - unit01(b.id)));
  const keep = k === '(none)' ? list : list.slice(0, limit);
  dropped += list.length - keep.length;
  capped.push(...keep);
}

const train = [], calib = [];
for (const r of capped) ((isFree(r) ? r.split === 'calib' : unit01('calib:' + scenarioId(r.id)) < CALIB_FRACTION) ? calib : train).push(r);

const write = (f, list) => writeFileSync(join(ROOT, f), list.sort((a, b) => a.id.localeCompare(b.id)).map(r => JSON.stringify(r)).join('\n') + '\n');
write('data/nl/train-synth.jsonl', train);
write('data/nl/calib-synth.jsonl', calib);
write('data/nl/test-synth.jsonl', test);
console.log(JSON.stringify({ input: rows.length, typedDroppedAsEvalNearDuplicates: typedDropped, synthMatchingEval: unique.filter(r => r.split !== 'test' && evalTemplates.has(template(r.input))).length, duplicates: dupes, cappedOut: dropped, capPerIngredient: limit, train: train.length, calib: calib.length, test: test.length, ingredientsInTrain: new Set(train.map(r => r.ingredient)).size, ingredientsInTest: new Set(test.map(r => r.ingredient)).size }));
