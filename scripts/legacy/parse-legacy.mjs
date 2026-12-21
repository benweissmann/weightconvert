/**
 * The original start-anchored parser, kept ONLY as a reference to compare the current parser against
 * (tests/parser-fixtures.mjs checks that every alias still resolves at least as well as it did here).
 * Not part of the app bundle.
 *
 *   normalize()  rewrites spoken input into "<qty> <unit> <ingredient>"
 *   tokenize()   splits that from the first character
 *   resolveIngredient() / computeGrams() are shared with src/pipeline-a.js
 */
import { normalize, setUnits } from './normalize.js';
import { loadData, resolveIngredient, computeGrams } from '../../src/pipeline-a.js';

let _units = null;

export function loadLegacyData(ingredientsJson, unitsJson, aliasesJson) {
  loadData(ingredientsJson, unitsJson, aliasesJson);
  setUnits(unitsJson);
  _units = unitsJson;
  _unitAliases = null;
}

// ─── Tokenizer ───────────────────────────────────────────────────────────────

const VULGAR = {
  '½': 0.5, '⅓': 1/3, '⅔': 2/3, '¼': 0.25, '¾': 0.75,
  '⅕': 0.2, '⅖': 0.4, '⅗': 0.6, '⅘': 0.8,
  '⅙': 1/6, '⅚': 5/6, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875,
};

const WORD_NUMS = {
  'a': 1, 'an': 1, 'one': 1, 'two': 2, 'three': 3, 'four': 4, 'five': 5,
  'six': 6, 'seven': 7, 'eight': 8, 'nine': 9, 'ten': 10,
  'half': 0.5, 'quarter': 0.25, 'third': 1/3,
};

// Compound word-number phrases, checked before single-word patterns
const COMPOUND_QTYS = [
  [/^one\s+and\s+a?\s*half\b/i,    1.5],
  [/^one\s+and\s+a?\s*quarter\b/i, 1.25],
  [/^one\s+and\s+a?\s*third\b/i,   1 + 1/3],
  [/^a\s+half\b/i,                  0.5],
  [/^a\s+quarter\b/i,               0.25],
  [/^a\s+third\b/i,                 1/3],
  [/^one\s+half\b/i,                0.5],
  [/^one\s+quarter\b/i,             0.25],
  [/^one\s+third\b/i,               1/3],
  [/^three\s+quarters?\b/i,         0.75],
  [/^two\s+thirds?\b/i,             2/3],
];

function parseQuantity(s) {
  s = s.trim();
  for (const [ch, val] of Object.entries(VULGAR)) s = s.replace(ch, ` ${val} `);
  s = s.trim();

  const wordMatch = s.match(/^([a-z]+)$/i);
  if (wordMatch && WORD_NUMS[wordMatch[1].toLowerCase()] !== undefined) {
    return WORD_NUMS[wordMatch[1].toLowerCase()];
  }

  const mixed = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return parseInt(mixed[1]) + parseInt(mixed[2]) / parseInt(mixed[3]);

  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return parseInt(frac[1]) / parseInt(frac[2]);

  const range = s.match(/^([\d\.]+)\s+to\s+([\d\.]+)$/i);
  if (range) return (parseFloat(range[1]) + parseFloat(range[2])) / 2;

  const n = parseFloat(s);
  return isNaN(n) ? null : n;
}

// Single-letter units (t/T) must match case-sensitively to avoid t↔T confusion
const CASE_SENSITIVE_UNITS = new Set(['t', 'T', 'c', 'C', 'l', 'L']);

// All unit aliases sorted longest-first so multi-word units match before substrings
let _unitAliases = null;
function getUnitAliases() {
  if (_unitAliases) return _unitAliases;
  _unitAliases = Object.keys(_units.lookup).sort((a, b) => b.length - a.length);
  return _unitAliases;
}

function tokenize(input) {
  let s = input.trim().replace(/\s+/g, ' ');

  // Strip leading modifiers
  s = s.replace(/^(heaping|heaped|scant|level|about|approx\.?|roughly|around|~)\s+/i, '');

  // Normalise vulgar fractions inline
  for (const [ch, val] of Object.entries(VULGAR)) s = s.replace(ch, ` ${val} `);
  s = s.replace(/\s+/g, ' ').trim();

  // Try compound word-number phrases first ("a quarter", "one half", …)
  let quantityRaw = null;
  let quantityVal = null;
  let rest = s;

  for (const [re, val] of COMPOUND_QTYS) {
    const m = s.match(re);
    if (m) {
      quantityRaw = m[0];
      quantityVal = val;
      rest = s.slice(m[0].length).trim();
      break;
    }
  }

  // Standard quantity patterns
  if (quantityRaw === null) {
    const qtyPatterns = [
      /^(\d+\s+\d+\s*\/\s*\d+)/,
      /^(\d+\s*\/\s*\d+)/,
      /^([\d\.]+)\s+to\s+([\d\.]+)/i,
      /^([\d\.]+)/,
      /^([a-z]+)/i,
    ];
    for (const pat of qtyPatterns) {
      const m = s.match(pat);
      if (m) {
        const qty = parseQuantity(m[0]);
        if (qty !== null) {
          quantityRaw = m[0];
          quantityVal = qty;
          rest = s.slice(m[0].length).trim();
          break;
        }
      }
    }
  }

  // Strip "of [the]" and leading article "a/an" between quantity and unit/ingredient
  rest = rest.replace(/^of\s+(the\s+)?/i, '')
  rest = rest.replace(/^an?\s+(?=\w)/i, '');

  // Find unit
  let unitKey = null;
  let unitMl = null;
  let unitMassG = null;
  let ingredientPhrase = rest;

  const unitAliases = getUnitAliases();
  for (const alias of unitAliases) {
    const isCaseSensitive = CASE_SENSITIVE_UNITS.has(alias);
    const flags = isCaseSensitive ? '' : 'i';
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Single-letter units: must be followed by space or end (no trailing 's')
    const pattern = alias.length === 1
      ? `^${escaped}(?=\\s|$)`
      : `^${escaped}s?\\b`;
    const re = new RegExp(pattern, flags);
    const m = rest.match(re);
    if (m) {
      const entry = _units.lookup[alias];
      unitKey = entry.canonical;
      unitMl = entry.ml;
      unitMassG = entry.massG;
      ingredientPhrase = rest.slice(m[0].length).trim().replace(/^of\s+(the\s+)?/i, '').trim();
      break;
    }
  }

  return {
    quantity: quantityVal,
    unit: unitKey,
    unitMl,
    unitMassG,
    ingredientPhrase: ingredientPhrase.toLowerCase().trim(),
  };
}

// ─── Parse ───────────────────────────────────────────────────────────────────

export function parseLegacy(input) {
  const { text: normalized, steps: normalizeSteps } = normalize(input);
  const { quantity, unit, unitMl, unitMassG, ingredientPhrase } = tokenize(normalized);

  const resolution = ingredientPhrase
    ? resolveIngredient(ingredientPhrase)
    : { ingredient: null, confidence: 0, method: 'none' };

  const grams = resolution.ingredient
    ? computeGrams(quantity, unitMl, unitMassG, resolution.ingredient)
    : null;

  let confidence = resolution.confidence;
  if (quantity === null) confidence *= 0.5;
  // unitless is fine for per-item ingredients; penalise only for volume/mass ingredients
  if (unit === null && !resolution.ingredient?.perItem) confidence *= 0.6;
  if (grams === null) confidence *= 0.3;

  return {
    input,
    quantity,
    unit,
    ingredient: resolution.ingredient?.name ?? null,
    grams,
    confidence: Math.round(confidence * 100) / 100,
    debug: {
      normalized,
      normalizeSteps,
      ingredientPhrase,
      method: resolution.method,
      topCandidates: resolution.topCandidates ?? [],
      unitMl,
      unitMassG,
      sourceRow: resolution.ingredient
        ? { name: resolution.ingredient.name, grams: resolution.ingredient.grams, volume: resolution.ingredient.volume }
        : null,
    },
  };
}
