/**
 * Pipeline A — Deterministic ingredient parser
 *
 * Input:  raw string, typed ("1/2 c flour") or dictated ("um two, no, three tablespoons of honey")
 * Output: { quantity, unit, ingredient, grams, confidence, abstain, signals, debug }  (see parse())
 *
 * extract.js finds the amount and the ingredient mention; this file resolves names, computes grams and
 * turns the evidence into a confidence. (The original start-anchored parser lives in
 * scripts/legacy/parse-legacy.mjs, for comparison only.)
 */

import { gramsEachFor, normalizeSizes } from './sizes.js';
import { extract, extractAmount, setExtractData, editDistance, MAX_INPUT_CHARS, DESCRIPTORS, UNIT_MODS } from './extract.js';

// ─── Data (loaded once) ──────────────────────────────────────────────────────

let _ingredients = null;
let _aliases = null;

export function loadData(ingredientsJson, unitsJson, aliasesJson) {
  _ingredients = ingredientsJson;
  _aliases = aliasesJson;
  setExtractData(ingredientsJson, unitsJson, aliasesJson);
  buildFormWords(ingredientsJson);
  _ingredientIndex = null;
  _byName = null;
  _literal = null;
  _families = null;
}

// ─── Ingredient resolver ─────────────────────────────────────────────────────

function trigrams(s) {
  const padded = `  ${s}  `;
  const tg = new Set();
  for (let i = 0; i < padded.length - 2; i++) tg.add(padded.slice(i, i + 3));
  return tg;
}

function dice(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter++;
  return (2 * inter) / (a.size + b.size);
}

// Filler words to strip before matching (adjectives/descriptors unlikely in KA names)
const FILLER_RE = /\b(fresh|dried|frozen|canned|cooked|raw|cold|warm|hot|melted|softened|unsalted|salted|whole|ground|chopped|sliced|diced|minced|packed|sifted|sieved|heaping|large|small|medium)\b/gi;

let _ingredientIndex = null;
const FUZZY_CONSENSUS_WEIGHT = 0.85;

function getIngredientIndex() {
  if (_ingredientIndex) return _ingredientIndex;
  _ingredientIndex = _ingredients.map(i => ({
    ...i,
    nameLower: i.name.toLowerCase(),
    tg: trigrams(i.name.toLowerCase()),
  }));
  return _ingredientIndex;
}

function resolvePhrase(phrase) {
  const index = getIngredientIndex();
  const p = phrase.toLowerCase().trim();
  if (!p) return null;

  // 1. Alias exact match
  if (Object.hasOwn(_aliases, p)) {
    const match = index.find(i => i.name === _aliases[p]);
    if (match) return { ingredient: match, confidence: 0.95, method: 'alias' };
  }

  // 2. Exact name match
  const exact = index.find(i => i.nameLower === p);
  if (exact) return { ingredient: exact, confidence: 1.0, method: 'exact' };

  // 3. Prefix match
  const prefix = index.filter(i => i.nameLower.startsWith(p));
  if (prefix.length === 1) return { ingredient: prefix[0], confidence: 0.9, method: 'prefix' };
  if (prefix.length > 1) {
    return { ingredient: prefix.sort((a, b) => a.nameLower.length - b.nameLower.length)[0], confidence: 0.75, method: 'prefix-ambiguous' };
  }

  // 4. Contains match
  const contains = index.filter(i => i.nameLower.includes(p));
  if (contains.length === 1) return { ingredient: contains[0], confidence: 0.8, method: 'contains' };

  // 5. Trigram fuzzy
  const pTg = trigrams(p);
  const scored = index
    // Typo matching prefers the King Arthur-sourced rows: newer consensus rows are mostly narrower variants
    // ("Date syrup", "Apple butter") that should not capture misspellings of the common ingredient.
    .map(i => ({ ingredient: i, score: dice(pTg, i.tg) * (i.origin === 'consensus' ? FUZZY_CONSENSUS_WEIGHT : 1) }))
    .filter(x => x.score > 0.2)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return {
      ingredient: scored[0].ingredient,
      confidence: scored[0].score * 0.85,
      method: 'fuzzy',
      topCandidates: scored.slice(0, 5).map(x => ({ name: x.ingredient.name, score: x.score })),
    };
  }

  return null;
}

export function resolveIngredient(phrase) {
  // Try the phrase as-is
  const direct = resolvePhrase(phrase);
  if (direct && direct.confidence >= 0.5) return direct;

  // Strip filler adjectives and retry ("cold butter" → "butter")
  const stripped = phrase.replace(FILLER_RE, '').replace(/\s+/g, ' ').trim();
  if (stripped && stripped !== phrase) {
    const strippedResult = resolvePhrase(stripped);
    if (strippedResult && (!direct || strippedResult.confidence > direct.confidence)) {
      return { ...strippedResult, method: strippedResult.method + '+stripped' };
    }
  }

  // Try progressively shorter suffixes ("gf bread flour" → "bread flour" → "flour")
  const words = phrase.split(/\s+/);
  for (let start = 1; start < Math.min(words.length, 4); start++) {
    const sub = words.slice(start).join(' ');
    if (sub.length < 3) continue;
    const subResult = resolvePhrase(sub);
    if (subResult && subResult.confidence >= 0.5) {
      return { ...subResult, confidence: subResult.confidence * 0.9, method: subResult.method + '+suffix' };
    }
  }

  // Return best result we have, even if low confidence
  return direct ?? { ingredient: null, confidence: 0, method: 'none' };
}

// ─── Weight computation ───────────────────────────────────────────────────────

// Two decimals below 10 g in the returned value, so that small amounts (1/8 tsp of yeast) are not rounded off
// by more than they weigh. (The page itself displays one decimal; see renderResult in main.js.)
function roundGrams(g) {
  return g < 10 ? Math.round(g * 100) / 100 : Math.round(g * 10) / 10;
}

// `text` is the line the amount came from: it may name a size ("3 jumbo eggs") that changes the per-item weight.
export function computeGrams(quantity, unitMl, unitMassG, ingredient, text = '') {
  if (!ingredient || quantity === null) return null;
  if (unitMl !== null) {
    if (!ingredient.gPerMl) return null;
    return roundGrams(quantity * unitMl * ingredient.gPerMl);
  }
  if (unitMassG !== null) return roundGrams(quantity * unitMassG);
  // Unitless count: per-item ingredient (eggs, etc.) — multiply by per-item weight
  if (unitMl === null && unitMassG === null && ingredient.perItem && ingredient.gramsEach) {
    const each = gramsEachFor(ingredient, text);
    return each == null ? null : roundGrams(quantity * each);
  }
  return null;
}

// ─── Main parse function ──────────────────────────────────────────────────────

let _byName = null;
function byName(name) {
  if (!_byName) _byName = new Map(getIngredientIndex().map(i => [i.name, i]));
  return _byName.get(name) ?? null;
}

// The ingredient a phrase names letter for letter: an alias key or a canonical name (case-insensitive).
let _literal = null;
function literalName(phrase) {
  if (!_literal) {
    _literal = new Map();
    for (const i of getIngredientIndex()) _literal.set(i.nameLower, i);
    // aliases win over names, as they always have
    for (const [alias, name] of Object.entries(_aliases)) { const row = byName(name); if (row) _literal.set(alias.toLowerCase(), row); }
  }
  return _literal.get(phrase) ?? null;
}

const MENTION_BASE = { exact: 0.95, stem: 0.93, bag: 0.92, squash: 0.9, typo: 0.8, repair: 0.85 };
const COUNT_NOUNS = new Set(['piece', 'pieces', 'pc', 'pcs', 'ea', 'each', 'item', 'items']);
const WHOLE_PHRASE_METHODS = new Set(['alias', 'exact', 'prefix', 'contains', 'alias+stripped', 'exact+stripped', 'prefix+stripped', 'contains+stripped']);
// Trigram-Dice score of the whole phrase against a canonical name: ≥ GOOD is a near-identical spelling.
const FUZZY_GOOD = 0.75;
// A one-word spelling guess shorter than this is declined.
const SHORT_GUESS = 7;

const nameWordsOf = name => name.split(/[^a-z0-9]+/).filter(Boolean);
// The head of a database name: the last word outside brackets and before any comma ("Grape Nuts" → "nuts",
// "Almonds, whole (unblanched)" → "almonds").
const headOf = nameLower => nameWordsOf(nameLower.split(/[(,;]/)[0]).pop() ?? '';
function headAgrees(phrase, nameLower) {
  const head = headOf(phrase.toLowerCase());
  const w = headOf(nameLower);
  if (!head || !w) return false;
  const slack = head.length >= SHORT_GUESS ? 2 : head.length >= 4 ? 1 : 0;
  return w === head || (slack > 0 && Math.abs(w.length - head.length) <= slack && editDistance(head, w, slack) <= slack);
}

// State words: the descriptors the database itself uses, in brackets, to tell one form of a food from another
// ("(chopped)", "(fresh, sliced)", "(cooked)"). A word counts when it stands alone as a form somewhere, or is not
// a size word. Size words are the ones that can also modify a measure ("a large cup", "2 large eggs"): "large"
// occurs only inside "large flakes", so it describes the pieces, not the state.
let FORM_WORDS = new Set();
const UNPROCESSED = new Set(['fresh', 'raw', 'whole']);
const unprocessed = w => UNPROCESSED.has(w) || (w.startsWith('un') && DESCRIPTORS.has(w.slice(2)));
function buildFormWords(ingredients) {
  FORM_WORDS = new Set();
  for (const ing of ingredients) {
    for (const m of ing.name.toLowerCase().matchAll(/\(([^)]*)\)/g)) {
      for (const item of m[1].split(/,| or | and /)) {
        const ws = nameWordsOf(item);
        for (const w of ws) if (DESCRIPTORS.has(w) && (ws.length === 1 || !UNIT_MODS.has(w))) FORM_WORDS.add(w);
      }
    }
  }
  // "(unsifted)" makes "sifted" a state too, and the other way round
  for (const w of [...FORM_WORDS]) {
    const other = w.startsWith('un') ? w.slice(2) : `un${w}`;
    if (DESCRIPTORS.has(other)) FORM_WORDS.add(other);
  }
}
// A state word said with the name that neither the database name nor the matched text contains: the weight we
// have is for another form. A listed alias that covers the combination ("whole milk" → "Milk (fresh)") explains it.
//   in front of the name ("cooked grits", "ground chia seeds", "chopped almonds") it is the state the food
//     was measured in, so it conflicts whether or not the row declares a state of its own;
//   behind it ("ginger, ground", "carrots sliced") it conflicts with a row that declares another state
//     ("Ginger (fresh, sliced)"); for a row that declares none it is what happens after measuring ("cocoa butter,
//     chopped", "butter, melted").
//   "fresh", "raw", "whole" and the "un-" words ("uncooked") say that nothing was done to the food, so they too
//     only disagree with a row that declares some other state ("fresh lemon juice" is fine).
// Pieces: a row whose name says the food is in bits ("Chocolate Chips", "Toffee chunks", "Coconut (… shredded)",
// "Walnuts (chopped)"). A cup of pieces holds air, so a word that says the pieces are gone or pressed together
// ("melted chocolate chips", "packed shredded coconut") makes it a different cup. Fats, syrups and powders are not
// pieces: "melted butter", "softened cream cheese", "packed brown sugar" weigh what the row says.
const PIECE_NOUNS = new Set(['chip', 'chunk', 'piece', 'flake', 'bit', 'nib', 'shred', 'morsel', 'sliver', 'cube']);
const CUT_WORDS = new Set(['chopped', 'diced', 'shredded', 'grated', 'sliced', 'slivered', 'minced', 'crushed', 'cubed']);
const COLLAPSING = new Set(['melted', 'softened', 'mashed', 'packed', 'sifted', 'pureed', 'liquid']);
const isPieces = nameLower => nameWordsOf(nameLower).some(w => PIECE_NOUNS.has(w.replace(/s$/, '')) || CUT_WORDS.has(w));
function formConflict(descriptors, setOff, ingredient, mentionText) {
  const name = new Set([...nameWordsOf(ingredient.nameLower), ...nameWordsOf(mentionText ?? '')]);
  const alias = k => Object.hasOwn(_aliases, k) && _aliases[k] === ingredient.name;
  const covered = w => !!mentionText && (alias(`${w} ${mentionText}`) || alias(`${mentionText} ${w}`));
  const declared = nameWordsOf(ingredient.nameLower).some(w => FORM_WORDS.has(w));
  const odd = w => FORM_WORDS.has(w) && !name.has(w) && !covered(w);
  // ("powdered sugar, sifted" against "(unsifted)": sifting after measuring is exactly what the row describes)
  if (isPieces(ingredient.nameLower) && [...descriptors, ...setOff].some(w => COLLAPSING.has(w) && !name.has(w) && !covered(w))) return true;
  // "chopped pecans, toasted": once the form the row is measured in has been said, what follows is preparation
  const formSaid = [...descriptors, ...nameWordsOf(mentionText ?? '')].some(w => FORM_WORDS.has(w) && !odd(w));
  return descriptors.some(w => odd(w) && (declared || !unprocessed(w))) || (declared && !formSaid && setOff.some(w => odd(w) && !name.has(`un${w}`)));
}

// Rows for the same food in another basis: the name outside the brackets is the same, give or take a plural
// ("Egg (fresh)" by the piece and "Eggs (whole, beaten)" by volume).
let _families = null;
const familyKey = nameLower => nameWordsOf(nameLower.split(/[(,;]/)[0]).map(w => (w.length > 3 ? w.replace(/s$/, '') : w)).join(' ');
function siblingFor(row, basis, said) {
  if (!_families) {
    _families = new Map();
    for (const i of getIngredientIndex()) { const k = familyKey(i.nameLower); if (!_families.has(k)) _families.set(k, []); _families.get(k).push(i); }
  }
  const has = r => (basis === 'volume' ? !!r.gPerMl : !!(r.perItem && r.gramsEach));
  if (has(row)) return null;
  const cands = (_families.get(familyKey(row.nameLower)) ?? []).filter(r => r !== row && has(r));
  // a sibling whose own form was not asked for ("(dried)") is passed over while another one is left
  const stated = r => nameWordsOf(/\(([^)]*)\)/.exec(r.nameLower)?.[1] ?? '').filter(w => FORM_WORDS.has(w)).every(w => said.has(w));
  const fits = cands.filter(stated);
  const pick = fits.length ? fits : cands;
  return pick.length === 1 ? pick[0] : null;
}
const FUZZY_OK = 0.6;
const LEGACY_BASE = { alias: 0.95, exact: 0.95, prefix: 0.9, contains: 0.8, 'prefix-ambiguous': 0.6 };

// main.js shows a deterministic result at or above SHOW_CONFIDENCE; abstentions are pinned below it.
const SHOW_CONFIDENCE = 0.15;
const ABSTAIN_CONFIDENCE = 0.1;
// Ceiling for a reading that leaves something unexplained: shown, but never presented as certain.
const UNSURE = 0.45;
// Ceiling for a reading with one soft spot.
const SOFT = 0.8;
// More than this is not a kitchen amount (100 kg); a typo or a pasted number.
const MAX_GRAMS = 100000;

// What each hazard reported by extract.js does to the confidence. 0 = abstain ('ambiguous-amount').
const HAZARD_CAP = {
  'adjacent-number': 0,        // a number touching the amount that is not part of it: "2 8 oz", "half of 2 cups", "1 500 g"
  'mixed-units': 0,            // "1 cup plus 2 oz": a volume and a weight joined
  'odd-number': 0,             // number syntax we do not read: "-2", "1e3", "1/3/4"
  multiplier: 0,               // "double", "twice", "x 2": scaling we do not do
  'unit-swap': 0,              // "1 cup, no, grams": a correction to a unit of another kind, or the unit to convert to?
  'unit-restart': 0,           // "a teaspoon, tablespoon of vanilla": another unit after the amount, with no repair cue
  'second-amount': 0,          // a second amount, or a bare number after the amount, with no joiner and no repair cue
  'stray-count': 0,            // a count of something unknown in the amount's own clause, or of the food itself: "2 packages cream cheese, 8 oz"
  'leftover-number': UNSURE,   // a number elsewhere in the input that nothing accounts for
  'inconsistent-restatement': UNSURE, // "2 cups (500 g) flour": the two amounts do not agree
  'other-ingredient': UNSURE,  // a second, different ingredient is named and nothing says which one is meant
  'ambiguous-correction': UNSURE, // "milk no sugar": a correction, or "without sugar"?
  truncated: UNSURE,           // input was cut at MAX_INPUT_CHARS
  'ingredient-switch': SOFT,   // corrected to an unrelated ingredient
  'unit-correction': SOFT,     // "tablespoons, sorry, teaspoons"
  range: SOFT,                 // "2 to 3 cups" read as 2.5
  'stray-unit': SOFT,          // a unit with no number that is neither a correction nor a conversion target
  'decimal-comma': SOFT,       // "2,5 cups" read as 2.5
  'container-count': SOFT,     // "two 8 ounce packages" read as 16 ounces
  'homophone-name': SOFT,      // "flower" read as "flour"
  'loose-restatement': SOFT,   // "250 grams flour, about two cups": a second amount in the other kind of unit, read as the same amount again
  'spaced-fraction': SOFT,     // "1 /2 cup" read as 1/2
};

// How does `phrase` sit inside the database name it is a substring of?
//   'head'  the name is the phrase plus a qualifier: "garlic" in "Garlic (cloves, peeled)"
//   'tail'  the phrase ends the name or sits in its qualifier: "vinegar" in "Balsamic vinegar", "cheddar" in
//           "Cheese (grated cheddar, jack, …)". Same family, but a more specific product than was asked for.
//   'stem'  the name goes on with more words: "apple juice" in "Apple juice concentrate", "cinnamon" in
//           "Cinnamon-Sugar". English puts the head last, so that is a different product.
//   'none'  not at word boundaries: "love" in "cloves"
function partOfName(phrase, nameLower) {
  const at = nameLower.indexOf(phrase);
  if (at < 0) return 'none';
  const pre = nameLower.slice(0, at);
  if (/[a-z0-9]$/.test(pre)) return 'none';
  // a word cut short at the end is someone still typing the name ("olive oi"): judge by what follows that word.
  // Anywhere but at the start of the name a cut-short word is just another word ("mince" in "Garlic (minced)").
  const rest = nameLower.slice(at + phrase.length);
  if (pre.trim() !== '' && /^[a-z0-9]/.test(rest)) return 'none';
  const post = rest.replace(/^[a-z0-9]+/, '');
  if (!/^\s*([(),]|$)/.test(post)) return 'stem';
  return pre.trim() === '' ? 'head' : 'tail';
}

/**
 * parse(input) → { input, quantity, unit, ingredient, grams, confidence, abstain, signals, debug }
 *
 * The amount and the ingredient are located anywhere in the input (see extract.js), so typed lines
 * ("1/2 c flour") and dictated ones ("um, flour, two no three cups") go through the same code. Input longer
 * than MAX_INPUT_CHARS is cut.
 *
 * A result is meant to be shown when grams != null and confidence ≥ 0.15. confidence describes the
 * evidence, it is not a similarity score, and it is a ceiling logic: every soft spot lowers it.
 *   ≥ 0.85     a known name or alias (exact, plural, reordered) next to one amount, and nothing in the input
 *              left unexplained; an explicit, marked correction ("no wait, three cups") is still in this band
 *   0.5–0.85   one soft spot: a long word whose spelling had to be corrected, an implied "one", a misspelt
 *              unit, a range read as its midpoint, a decimal comma, a fraction typed with a space, a unit-only
 *              or ingredient-switching correction, a stray unit, a count of containers multiplied out, the same
 *              amount said again in the other kind of unit, a sibling row chosen for the unit that was said
 *   0.15–0.5   a reading that leaves evidence unexplained or picks one of two readings: a number in another
 *              clause that counts something unknown, a second ingredient, a speech-recognition homophone read
 *              as a number, a long one-word name that is a spelling guess from end to end, a short word
 *              respelt inside a longer name, unknown words set off behind the name ("butter, cubed"), a name
 *              completed by a bare word behind a comma ("sugar, cinnamon"). Expect a real share of these to
 *              be wrong; they are offered for a second opinion.
 *   ≤ 0.1      abstain. `abstain` names the reason and nothing should be shown; ingredient / quantity /
 *              unit / grams still carry the best guess for debugging and for downstream models. Anything that
 *              could change the quantity (a stray count, a second amount with no joiner or repair cue) or
 *              the food (an unknown word in front of or behind the name, a state the row does not have,
 *              a list of ingredients) ends here, and every abstention is pinned at or below 0.1.
 *
 * abstain: null when an answer is offered, otherwise one of
 *   'no-ingredient' | 'weak-match' | 'unexplained-modifier' | 'compound-ingredient' | 'unexplained-head' |
 *   'ambiguous-ingredient' | 'multiple-ingredients' | 'ambiguous-amount' | 'out-of-range' | 'unknown-unit' |
 *   'no-quantity' | 'no-unit' | 'no-density' | 'low-confidence'
 *
 * signals: see the comments on the returned object. debug.normalizeSteps lists the rewrites that were applied
 * to the input before it could be read (empty for a clean typed line); it does not describe the evidence.
 */
export function parse(rawInput) {
  const input = normalizeSizes(String(rawInput ?? ''));     // "extra-large" / "x-large" -> "xl"
  const reasons = [];
  let x = null;
  let ingredient = null; let method = 'none'; let conf = 0; let topCandidates = []; let evidence = 'none';
  let shownPhrase = '';
  let M = null;

  // ── Typed line whose ingredient text is, letter for letter, an alias or a name: that reading wins ──
  const lit = literalTyped(input);
  if (lit) {
    x = lit.x; ingredient = lit.ingredient; method = 'literal'; conf = 0.95; evidence = 'literal'; shownPhrase = lit.phrase;
  } else {
    x = extract(input);
    M = x.mention;
  }

  // "1 cup egg whites" resolved to the per-piece row, "4 eggs, beaten" to the by-volume one: among rows of the
  // same food take the one that can answer in the unit that was said.
  const switchBasis = row => {
    if (!row || x.unknownUnit || x.unit?.massG != null) return row;
    const basis = x.unit?.ml != null ? 'volume' : x.quantity != null && x.unit == null ? 'count' : null;
    const said = [...(x.descriptors ?? []), ...(x.setOff ?? []), ...nameWordsOf(shownPhrase || x.mentionText || '')];
    const other = basis ? siblingFor(row, basis, new Set(said)) : null;
    if (!other) return row;
    // what was said must still fit: a word that is neither a descriptor nor in the sibling's name ("powdered
    // egg whites" against "Egg white (fresh)") names something the sibling is not
    const fam = new Set(nameWordsOf(other.nameLower).map(w => w.replace(/s$/, '')));
    if (said.some(w => !DESCRIPTORS.has(w) && !fam.has(w.replace(/s$/, '')))) return row;
    evidence += ':sibling'; conf = Math.min(conf, SOFT);
    return other;
  };

  // ── Ingredient ──
  const phrase = lit ? lit.phrase : (x.typedShape && x.typedPhrase != null ? x.typedPhrase : x.phrase);
  if (lit) {
    // resolved above
  } else if (M) {
    shownPhrase = phrase;
    ingredient = byName(M.name);
    method = `mention-${M.tier}`;
    conf = MENTION_BASE[M.tier] - (M.tier === 'typo' ? 0.05 * (M.typos - 1) : 0);
    // a one-word name that is a guess from end to end ("butor" → Butter, but also "batter" → Butter)
    if (M.tier === 'typo' && M.allTypo) {
      // Short words have many real neighbours ("peas" is one letter from "pears"), so a short word that is a
      // guess from end to end is as likely another food as a slip: decline. A long one is shown, unsure.
      if ((x.mentionText ?? '').replace(/[^a-z]/g, '').length < SHORT_GUESS) { conf = ABSTAIN_CONFIDENCE; reasons.push('weak-match'); }
      else conf = Math.min(conf, UNSURE);
    }
    evidence = `m:${M.tier}`;
    shownPhrase = x.mentionText || phrase;
    const loose = x.before.length > 0 || x.after.length > 0;
    if (loose && phrase) {
      // Words next to the match are unaccounted for. Ask the whole-phrase resolver: if a name or alias
      // explains the full phrase (prefix / contains / exact) that reading wins or confirms.
      shownPhrase = phrase;
      const L = resolveIngredient(phrase);
      const part = L.ingredient && /^(prefix|contains)/.test(L.method) ? partOfName(phrase, L.ingredient.nameLower) : 'head';
      const whole = WHOLE_PHRASE_METHODS.has(L.method) && L.confidence >= 0.75 && part !== 'none' && part !== 'stem';
      if (L.ingredient && whole && L.ingredient.name === M.name) {
        evidence += ':agree';
      } else if (L.ingredient && whole) {
        ingredient = L.ingredient; method = L.method; conf = LEGACY_BASE[L.method.replace(/\+.*/, '')] ?? 0.8; evidence = `l:${L.method}`;
        if (part === 'tail') { conf = Math.min(conf, UNSURE); evidence += ':tail'; }
      } else if (x.glued || x.before.length) {
        // Unexplained words in front of the match change what it is ("almond milk", "soy sauce"): abstain.
        // The whole-phrase fuzzy reading is kept as the best guess, and shown when it is a near-identical spelling.
        evidence += x.glued ? ':glued' : ':mod';
        conf = ABSTAIN_CONFIDENCE; reasons.push(x.glued ? 'compound-ingredient' : 'unexplained-modifier');
        const score = L.method === 'fuzzy' ? (L.topCandidates?.[0]?.score ?? 0) : 0;
        if (L.ingredient && score >= FUZZY_GOOD && headAgrees(phrase, L.ingredient.nameLower)) {
          ingredient = L.ingredient; method = L.method; topCandidates = L.topCandidates ?? [];
          evidence += ':fuzzy'; conf = 0.6; reasons.length = 0;
        } else if (L.ingredient && L.method === 'fuzzy') {
          ingredient = L.ingredient; method = L.method; topCandidates = L.topCandidates ?? []; evidence += ':lowfuzzy';
        }
      } else if (M.len === 1) {
        // "almond extract", "chia pudding", "cream of tartar": English puts the head noun last, so a lone known
        // word followed by an unexplained one is more likely the modifier of something we do not have…
        evidence += ':trail1'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-head');
        // …unless the whole phrase is a near-identical spelling of a name that contains that word ("maple sirip").
        // The unknown word must itself be a near-spelling of another word of that name, which rules out
        // "butter beans" → Butter.
        const score = L.method === 'fuzzy' ? (L.topCandidates?.[0]?.score ?? 0) : 0;
        const nameWords = L.ingredient ? L.ingredient.nameLower.split(/[^a-z0-9]+/) : [];
        const tail = x.after[0] ?? '';
        if (L.ingredient && score >= FUZZY_OK && x.after.length === 1 && tail.length >= 4 && nameWords.includes(x.mentionText)
            && nameWords.some(w => w !== x.mentionText && w.length >= 4 && editDistance(tail, w, 2) <= 2)) {
          ingredient = L.ingredient; method = L.method; topCandidates = L.topCandidates ?? [];
          evidence += ':fuzzy'; conf = UNSURE; reasons.length = 0;
        }
      } else {
        // The same holds behind a name of any length ("peanut butter chips", "cream cheese frosting"): the last
        // word is the head, and we do not know it. By weight the grams would be right whatever the food is, but
        // the food shown would not be, so this abstains for every kind of unit.
        evidence += ':trail'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-head');
      }
    }
    // "cookie batter" read as "cookie butter": a short word respelt inside a longer name may be a word of its own
    if (M.tier === 'typo' && !M.allTypo && M.shortFix) { evidence += ':shortfix'; conf = Math.min(conf, UNSURE); }
    // "milk, soy" / "chickpeas, drained": words set off behind the name that we do not know
    if (x.postMod.length) { evidence += ':postmod'; conf = Math.min(conf, UNSURE); }
    if (M.inverted) { evidence += ':inverted'; conf = Math.min(conf, UNSURE); }
    if (x.unitHead) { evidence += ':unithead'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-head'); }
    if (x.postName.length) { evidence += ':postname'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-modifier'); }
    if (x.qualifier.length) { evidence += ':qualifier'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-modifier'); }
    if (x.orphan.length && !M.afterMeasure) { evidence += ':orphan'; conf = Math.min(conf, 0.6); }
    if (M.ambiguous) { evidence += ':ambiguous'; conf = ABSTAIN_CONFIDENCE; reasons.push('ambiguous-ingredient'); }
    // "ground ginger" against "Ginger (fresh, sliced)", "cooked grits" against "Grits (dry)": the form asked for
    // is not the form we have a weight for. By weight the form does not matter, and a count of whole items
    // ("2 large egg yolks", "4 eggs, beaten") weighs the same in any state, so this only applies to volumes.
    ingredient = switchBasis(ingredient);
    if (ingredient && conf > ABSTAIN_CONFIDENCE && x.unit?.ml != null && formConflict(x.descriptors, x.setOff, ingredient, x.mentionText)) {
      evidence += ':form'; conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-modifier');
    }
  } else if (phrase) {
    shownPhrase = phrase;
    const L = resolveIngredient(phrase);
    ingredient = L.ingredient; method = L.method; topCandidates = L.topCandidates ?? [];
    const base = L.method.replace(/\+.*/, '');
    const extra = /\+(.*)/.exec(L.method)?.[1] ?? '';
    evidence = `l:${base}${extra ? '+' : ''}`;
    if (!ingredient) { conf = 0; reasons.push('no-ingredient'); }
    else if (extra.includes('suffix')) { conf = ABSTAIN_CONFIDENCE; reasons.push('unexplained-modifier'); }
    else if (base === 'fuzzy') {
      const score = topCandidates[0]?.score ?? 0;
      evidence += ':' + (Math.floor(score * 10) / 10).toFixed(1);
      // The last word names the thing ("vegetable stock" is a stock, not "Vegetable oil"): a fuzzy reading
      // counts only when that word is, give or take a slip, a word of the matched name.
      if (!headAgrees(phrase, ingredient.nameLower)) { conf = ABSTAIN_CONFIDENCE; reasons.push('weak-match'); evidence += ':head'; }
      else if (score >= FUZZY_GOOD) conf = 0.6; else if (score >= FUZZY_OK) conf = 0.4;
      else { conf = ABSTAIN_CONFIDENCE; reasons.push('weak-match'); }
    } else {
      conf = (LEGACY_BASE[base] ?? 0.5) * (extra ? 0.95 : 1);
      // a prefix / substring of a name is only evidence when it is whole words, and enough of them ("soda", not "ap")
      const letters = phrase.replace(/[^a-z]/g, '').length;
      const part = base === 'alias' || base === 'exact' ? 'head' : partOfName(extra ? phrase.replace(FILLER_RE, '').replace(/\s+/g, ' ').trim() : phrase, ingredient.nameLower);
      if (part === 'none' || part === 'stem' || (base !== 'alias' && base !== 'exact' && letters < 4)) { conf = ABSTAIN_CONFIDENCE; reasons.push('weak-match'); evidence += `:${part}`; }
      else if (base === 'prefix-ambiguous') conf = Math.min(conf, 0.4);
      else if (part === 'tail') { conf = Math.min(conf, UNSURE); evidence += ':tail'; }
    }
  } else {
    reasons.push('no-ingredient');
  }

  if (!M) ingredient = switchBasis(ingredient);

  // ── Amount ──
  // "an egg": the article is the count for per-item ingredients
  const quantity = x.quantity ?? (x.articleCount && ingredient?.perItem ? 1 : null);
  const unitEntry = x.unit;
  const unit = unitEntry?.canonical ?? null;
  const unitMl = unitEntry?.ml ?? null;
  const unitMassG = unitEntry?.massG ?? null;
  // "four pieces" of a per-item ingredient, or its own count noun ("3 cloves" of "Garlic (cloves, …)"), is a count.
  let unknownUnit = x.unknownUnit;
  if (unknownUnit && ingredient?.perItem && x.unknownUnitWord) {
    const w = x.unknownUnitWord.replace(/s$/, '');
    if (COUNT_NOUNS.has(x.unknownUnitWord) || new RegExp(`\\b${w}s?\\b`).test(ingredient.nameLower)) unknownUnit = false;
  }
  let grams = ingredient && !unknownUnit ? computeGrams(quantity, unitMl, unitMassG, ingredient, input) : null;
  if (!Number.isFinite(grams)) grams = null;
  // A per-item row weighs its own item: "Garlic (cloves, …)" is listed per "1 large head", so a count of garlic
  // or of cloves is not a count of heads. Rows listed as "1 large" (eggs) have no item noun and count as said.
  if (ingredient?.perItem && unitMl == null && unitMassG == null && grams != null) {
    const item = nameWordsOf(String(ingredient.volume ?? '').toLowerCase()).find(w => !/^\d/.test(w) && !UNIT_MODS.has(w) && !DESCRIPTORS.has(w));
    if (item && !new RegExp(`\\b${item}s?\\b`).test(input.toLowerCase())) { conf = Math.min(conf, ABSTAIN_CONFIDENCE); reasons.push('no-unit'); }
  }

  let confidence = conf;
  const flags = [];
  // "sugar, cinnamon": two names joined across a comma into one entry may equally be a list of two foods
  if (M?.inverted) flags.push('possible-list');
  if (x.typoUnit) { confidence *= 0.9; flags.push('typo-unit'); }
  if (x.implicitOne) { confidence *= 0.85; flags.push('implicit-one'); }
  // "for cups", "have a cup": could be "four" / "half a", could be the words they are
  if (x.homophone) { confidence = Math.min(confidence, UNSURE); flags.push('homophone'); }
  // an explicit correction was applied: still a confident reading, but one more thing that can go wrong
  const corrected = x.signals.includes('correction');
  if (corrected) confidence *= 0.9;
  // "2 cups (500 g) flour": the amount said again in another kind of unit should come to the same weight
  const hazards = [...x.hazards];
  for (const r of x.restated ?? []) {
    const again = ingredient && grams ? computeGrams(r.qty, r.unit.ml ?? null, r.unit.massG ?? null, ingredient, input) : null;
    if (again != null && (again / grams < 0.75 || again / grams > 1.33) && !hazards.includes('inconsistent-restatement')) hazards.push('inconsistent-restatement');
  }
  // two amounts side by side that do not come to the same weight are two amounts, not one said twice
  if (hazards.includes('loose-restatement') && hazards.includes('inconsistent-restatement')) hazards.push('second-amount');
  let hardHazard = false;
  for (const h of hazards) {
    const cap = HAZARD_CAP[h] ?? UNSURE;
    if (cap === 0) hardHazard = true; else confidence = Math.min(confidence, cap);
  }
  // "2 / 3 eggs": a spaced slash in front of a count is as likely "2 or 3" as two thirds of an egg
  if (hazards.includes('spaced-fraction') && unitMl == null && unitMassG == null) hardHazard = true;
  if (hardHazard) { confidence = Math.min(confidence, ABSTAIN_CONFIDENCE); reasons.unshift('ambiguous-amount'); }
  // Two different ingredients each attached to an amount ("2 cups flour and 1 cup sugar"), or joined by a
  // conjunction ("milk and honey"), is not one conversion.
  if (x.rivals > 0) { confidence = Math.min(confidence, ABSTAIN_CONFIDENCE); flags.push('rivals'); reasons.unshift('multiple-ingredients'); }
  if (unknownUnit) reasons.push('unknown-unit');
  else if (quantity === null) reasons.push('no-quantity');
  else if (unit === null && ingredient && !ingredient.perItem) reasons.push('no-unit');
  else if (grams === null && ingredient) reasons.push('no-density');
  // nothing, a negative amount, or more than anyone weighs out
  if (quantity !== null && (!(quantity > 0) || (grams !== null && (grams > MAX_GRAMS || !(grams > 0))))) {
    confidence = Math.min(confidence, ABSTAIN_CONFIDENCE); reasons.unshift('out-of-range');
  }
  if (quantity === null) confidence *= 0.5;
  // unitless is fine for per-item ingredients; penalise only for volume/mass ingredients
  if (unit === null && !ingredient?.perItem) confidence *= 0.6;
  if (grams === null) confidence *= 0.3;
  confidence = Math.round(confidence * 100) / 100;

  const abstain = grams === null || confidence < SHOW_CONFIDENCE ? (reasons[0] ?? 'low-confidence') : null;
  // every abstention sits at or below ABSTAIN_CONFIDENCE, whatever led to it
  if (abstain) confidence = Math.min(confidence, ABSTAIN_CONFIDENCE);

  return {
    input: rawInput,
    quantity,
    unit,
    ingredient: ingredient?.name ?? null,
    grams,
    confidence,
    abstain,
    // Evidence behind the confidence, for a learned router. All fields are cheap, deterministic features.
    signals: {
      evidence,                              // 'literal', 'm:exact', 'm:typo', 'm:exact:mod', 'l:fuzzy:0.4', 'l:contains:tail', …
      flags,                                 // 'typo-unit' | 'implicit-one' | 'homophone' | 'rivals' | 'possible-list'
      hazards,                               // unexplained evidence; keys of HAZARD_CAP
      reading: x.signals,                    // how it was read: compound-quantity | correction | spoken-number | reorder | typo | typo-unit | homophone
      matchTier: lit ? 'literal' : (M ? M.tier : null), // literal | exact | stem | bag | squash | typo | repair, null = whole-phrase fallback
      unexplainedBefore: x.before.length + x.qualifier.length, // unknown words in front of the matched name (or added as "the … kind")
      unexplainedAfter: x.after.length,      // unknown words right behind it
      unknownAfterAmount: x.orphan.length,   // unknown words where the ingredient was expected
      rivals: x.rivals,                      // other ingredients that also sit next to an amount or are joined by and/or
      measures: x.measureCount,              // amounts mentioned (after merging "1 cup plus 2 tbsp")
      corrected,
      typedShape: x.typedShape,              // "<amount> <ingredient>" with nothing else
      tokens: x.tokens,
    },
    debug: {
      normalized: [quantity != null ? Math.round(quantity * 10000) / 10000 : null, unit, shownPhrase].filter(v => v != null && v !== '').join(' '),
      normalizeSteps: x.steps,               // rewrites applied to the input: filler | number-word | correction | spelling | …
      ingredientPhrase: shownPhrase,
      method,
      evidence,
      topCandidates,
      unitMl,
      unitMassG,
      sourceRow: ingredient
        ? { name: ingredient.name, grams: ingredient.grams, volume: ingredient.volume }
        : null,
    },
  };
}

// "<amount> <alias or name>": the longest tail of the line that is literally an alias or a canonical name,
// provided everything in front of it is one amount and nothing else.
function literalTyped(input) {
  const text = String(input ?? '').slice(0, MAX_INPUT_CHARS).replace(/\s+/g, ' ').trim().replace(/[\s.?!,;:]+$/, '');
  const words = text.split(' ');
  if (words.length < 2 || words.length > 16) return null;
  for (let k = 1; k < words.length; k++) {
    const phrase = words.slice(k).join(' ').toLowerCase();
    const row = literalName(phrase);
    if (!row) continue;
    const head = words.slice(0, k).join(' ').replace(/ of( the)?$/, '');
    const x = extractAmount(head);
    if (!x) continue;
    if (x.unit == null && !x.unknownUnit && !row.perItem) continue;      // "100 gram flour": the unit is not part of the name
    return { x, ingredient: row, phrase };
  }
  return null;
}
