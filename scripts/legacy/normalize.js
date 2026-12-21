/**
 * Spoken / conversational input normalizer of the ORIGINAL parser (see parse-legacy.mjs). Reference only.
 *
 * Voice dictation produces input the tokenizer was never designed for:
 *   "two cups of brown -- wait no white sugar"
 *   "um about a cup and a half of flour"
 *   "a cup of sugar, actually make that two"
 *   "1 cup flour plus 2 tablespoons"
 *
 * normalize() rewrites such input into the plain "<qty> <unit> <ingredient>"
 * shape the tokenizer understands. It is deliberately conservative: input that
 * contains none of the patterns below is returned unchanged (apart from
 * whitespace), so typed input behaves exactly as before.
 *
 * Returns { text, steps } where steps lists the rules that fired (for the
 * transparency panel and for debugging).
 */

// ─── Number words ────────────────────────────────────────────────────────────

const UNITS_WORDS = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS_WORDS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

const FRACTION_WORDS = {
  'a half': 0.5, 'one half': 0.5, 'half': 0.5,
  'a quarter': 0.25, 'one quarter': 0.25, 'quarter': 0.25,
  'a third': 1 / 3, 'one third': 1 / 3, 'third': 1 / 3,
  'three quarters': 0.75, 'three fourths': 0.75,
  'two thirds': 2 / 3,
  'an eighth': 0.125, 'one eighth': 0.125,
};

// Unit words a spoken quantity can attach to. Kept local (not from units.json)
// because it is only used to anchor homophone and "and a half" rules.
const UNIT_WORD = '(?:cups?|c|tablespoons?|tbsps?|tbs|teaspoons?|tsps?|sticks?|ounces?|oz|fluid ounces?|fl oz|pounds?|lbs?|grams?|g|kilograms?|kg|kilos?|milliliters?|millilitres?|ml|liters?|litres?|pints?|quarts?|gallons?)';

function fmt(n) {
  return String(Math.round(n * 10000) / 10000);
}

// Convert a run of number words ("twenty five", "two", "a") to a number, or null.
function wordsToNumber(phrase) {
  const p = phrase.trim().toLowerCase().replace(/-/g, ' ');
  if (p === 'a' || p === 'an' || p === 'one') return 1;
  if (p === 'a couple' || p === 'a couple of' || p === 'couple') return 2;
  if (p === 'a dozen' || p === 'dozen') return 12;
  if (p === 'a few') return 3;
  const parts = p.split(/\s+/);
  let total = 0;
  let seen = false;
  for (const w of parts) {
    if (w in TENS_WORDS) { total += TENS_WORDS[w]; seen = true; }
    else if (w in UNITS_WORDS) { total += UNITS_WORDS[w]; seen = true; }
    else if (w === 'and') continue;
    else return null;
  }
  return seen ? total : null;
}

const NUMBER_WORD_RE = '(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-](?:one|two|three|four|five|six|seven|eight|nine))?|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|a|an|\\d+(?:\\.\\d+)?)';
const FRACTION_RE = '(?:a half|one half|a quarter|one quarter|a third|one third|three quarters|three fourths|two thirds|an eighth|one eighth)';

function numberValue(token) {
  if (/^\d/.test(token)) return parseFloat(token);
  return wordsToNumber(token);
}

// ─── Rules ───────────────────────────────────────────────────────────────────

const FILLER_RE = /\b(?:um+|uh+|uhm+|erm+|er|ah+|hmm+|you know|i guess|i think|let'?s see|let me see|like|basically|just|okay|ok|so|well|maybe|probably)\b[,]?/gi;

const PREFIX_RE = /^(?:(?:and|then|next|also|now)\s+)*(?:(?:i|we)(?:'ll| will)? (?:need|want|have|use|add|got)|i'?m (?:using|adding)|i am (?:using|adding)|(?:can you |could you |please )?(?:convert|give me|add|put in|weigh|measure out|measure)|it says|the recipe (?:says|calls for|wants|needs)|recipe calls for|how (?:much|many grams) (?:does|do|is|are|in|of|would|will)?|how heavy is|what(?:'s| is| does) (?:the weight of|the weight for|it weigh for)?|what does)\s+/i;
const SUFFIX_RE = /\s+(?:weigh|weighs|in grams|into grams|to grams|in weight|please|for (?:this|the|my) (?:recipe|bread|cake|cookies|dough)|for this|thanks|thank you)\s*$/i;

// Speech-recognition homophones, only rewritten when directly followed by a unit.
const HOMOPHONE_QTY = [
  [new RegExp(`\\b(?:too|to)\\s+(?=${UNIT_WORD}\\b)`, 'gi'), 'two '],
  [new RegExp(`\\b(?:for|fore)\\s+(?=${UNIT_WORD}\\b)`, 'gi'), 'four '],
  [new RegExp(`\\bwon\\s+(?=${UNIT_WORD}\\b)`, 'gi'), 'one '],
  [new RegExp(`\\bate\\s+(?=${UNIT_WORD}\\b)`, 'gi'), 'eight '],
  [/\bhave (?=an?\s)/gi, 'half '],
  [/\bquart(?:er)? her\b/gi, 'quarter'],
];

const HOMOPHONE_WORDS = [
  [/\bflower\b/gi, 'flour'],
  [/\bflowers\b/gi, 'flour'],
  [/\btea spoons?\b/gi, m => (m.toLowerCase().endsWith('s') ? 'teaspoons' : 'teaspoon')],
  [/\btable spoons?\b/gi, m => (m.toLowerCase().endsWith('s') ? 'tablespoons' : 'tablespoon')],
  [/\bteas spoons?\b/gi, 'teaspoon'],
  [/\bserial\b/gi, 'cereal'],
  [/\bthyme\b/gi, 'thyme'],
  [/\bdoe\b/gi, 'dough'],
  [/\bbutter milk\b/gi, 'buttermilk'],
  [/(?<!resistant )\bcorn starch\b/gi, 'cornstarch'],  // "resistant corn starch" is its own alias
  [/\bcorn meal\b/gi, 'cornmeal'],
  [/\bpea nut\b/gi, 'peanut'],
];

// Correction markers: everything before the LAST marker is the discarded draft.
const CORRECTION_RE = /\s*(?:--+|—|–|\.\.\.|\b(?:wait,?\s*no|no,?\s*wait|wait,?\s*(?:actually|sorry)|wait|actually,?\s*(?:make (?:that|it)|no)?|i mean|i meant|scratch that|strike that|sorry,?\s*(?:make (?:that|it)|i mean)?|no,?\s*sorry|correction|oops|rather|make (?:that|it))\b|,\s*no\s*,|,\s*no\s+(?=\d|[a-z]))[,:]?\s*/gi;

const MODIFIER_RE = /\b(?:heaping|heaped|rounded|scant|level|generous|good|big|small|about|approximately|approx\.?|roughly|around|nearly|almost|like|maybe|exactly|precisely|just under|just over)\s+(?=(?:\d|a\b|an\b|one\b|two\b|three\b|half\b|quarter\b|cups?\b|c\b|tablespoons?\b|tbsps?\b|teaspoons?\b|tsps?\b|sticks?\b|ounces?\b|oz\b|pounds?\b|grams?\b|ml\b|liters?\b|pints?\b|quarts?\b))/gi;

// ─── Helpers that need the unit table ────────────────────────────────────────

let _units = null;
export function setUnits(unitsJson) { _units = unitsJson; }

function unitEntry(word) {
  if (!_units || !word) return null;
  const w = word.trim();
  return _units.lookup[w] ?? _units.lookup[w.toLowerCase()] ?? _units.lookup[w.toLowerCase().replace(/s$/, '')] ?? null;
}

// ─── Main ────────────────────────────────────────────────────────────────────

export function normalize(input) {
  const steps = [];
  let s = (input ?? '').replace(/\s+/g, ' ').trim();
  const original = s;

  // Dictation artefacts
  // (a final "." after a one-letter abbreviation like "p.b." or "b.p." is kept)
  s = s.replace(/\s*\b(?:period|full stop)\s*$/i, '').replace(/[?!]+$/, '').replace(/(?<!\b[a-z])\.$/i, '').trim();

  // Homophones (word level, then quantity level)
  for (const [re, rep] of HOMOPHONE_WORDS) {
    const before = s; s = s.replace(re, rep); if (s !== before) steps.push('homophone');
  }
  // Quantity homophones only in spoken-style text: with a digit present the
  // amount is already written ("1 cup gf cup for cup").
  if (!/\d/.test(s)) for (const [re, rep] of HOMOPHONE_QTY) {
    const before = s; s = s.replace(re, rep); if (s !== before) steps.push('homophone-qty');
  }

  // Corrections
  const corrected = applyCorrection(s);
  if (corrected !== s) { steps.push('correction'); s = corrected; }

  // Fillers, wrappers
  {
    const before = s;
    s = s.replace(FILLER_RE, ' ').replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
    let prev;
    do { prev = s; s = s.replace(PREFIX_RE, '').trim(); } while (s !== prev);
    do { prev = s; s = s.replace(SUFFIX_RE, '').trim(); } while (s !== prev);
    if (s !== before) steps.push('filler');
  }

  // Modifiers anywhere ("a heaping tablespoon of cocoa")
  {
    const before = s; s = s.replace(MODIFIER_RE, '').replace(/\s+/g, ' ').trim();
    if (s !== before) steps.push('modifier');
  }

  // Reordering: "flour, two cups" / "of the butter I want half a stick"
  {
    const m = s.match(new RegExp(`^([a-z][a-z' -]*?),\\s*(${NUMBER_WORD_RE}|${FRACTION_RE}|half|\\d[\\d\\/ .]*)\\s+(${UNIT_WORD})\\s*$`, 'i'));
    if (m) { s = `${m[2]} ${m[3]} ${m[1]}`; steps.push('reorder'); }
  }

  // Spoken quantities
  const q = normalizeQuantities(s);
  if (q !== s) { steps.push('spoken-quantity'); s = q; }

  // "1 cup flour plus 2 tablespoons" → single amount in the first unit
  const p = foldPlus(s);
  if (p !== s) { steps.push('compound-quantity'); s = p; }

  s = s.replace(/\s+/g, ' ').replace(/^[,\s]+|[,\s]+$/g, '').trim();
  return { text: s || original, steps: [...new Set(steps)] };
}

function normalizeQuantities(s) {
  let out = s;

  // "a cup and a half of X" / "two cups and a half X"
  out = out.replace(new RegExp(`\\b(${NUMBER_WORD_RE})\\s+(${UNIT_WORD})\\s+and\\s+(${FRACTION_RE})\\b`, 'gi'),
    (m, n, u, f) => {
      const base = numberValue(n); const frac = FRACTION_WORDS[f.toLowerCase()];
      return base === null ? m : `${fmt(base + frac)} ${u}`;
    });

  // "two and a half" / "one and three quarters"
  out = out.replace(new RegExp(`\\b(${NUMBER_WORD_RE})\\s+and\\s+(${FRACTION_RE})\\b`, 'gi'),
    (m, n, f) => {
      const base = numberValue(n); const frac = FRACTION_WORDS[f.toLowerCase()];
      return base === null ? m : fmt(base + frac);
    });

  // "half a cup" / "a quarter of a cup" / "three quarters of a cup" / "half of a cup"
  out = out.replace(new RegExp(`\\b(${FRACTION_RE}|half|quarter|third)\\s+(?:of\\s+)?(?:an?|one)\\s+(${UNIT_WORD})\\b`, 'gi'),
    (m, f, u) => `${fmt(FRACTION_WORDS[f.toLowerCase()])} ${u}`);

  // "half cup" / "quarter teaspoon"
  out = out.replace(new RegExp(`^(half|quarter|third)\\s+(${UNIT_WORD})\\b`, 'i'),
    (m, f, u) => `${fmt(FRACTION_WORDS[f.toLowerCase()])} ${u}`);

  // Multi-word numbers ("twenty five grams") and "a couple (of)"
  out = out.replace(new RegExp(`^(a couple(?: of)?|a dozen|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\\s-](?:one|two|three|four|five|six|seven|eight|nine)|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\\b`, 'i'),
    m => { const v = wordsToNumber(m.replace(/ of$/i, '')); return v === null ? m : fmt(v); });

  // "1 and 1/2 cups"
  out = out.replace(/\b(\d+)\s+and\s+(\d+)\s*\/\s*(\d+)\b/g, (m, a, b, c) => fmt(+a + +b / +c));

  return out;
}

// "<q1> <u1> [<ingredient>] plus/and <q2> <u2> [of] [<ingredient>]"
function foldPlus(s) {
  const num = `(\\d+(?:\\.\\d+)?(?:\\s*\\/\\s*\\d+)?|${NUMBER_WORD_RE})`;
  const re = new RegExp(`^${num}\\s+(${UNIT_WORD})\\s+(?:(.*?)\\s+)?(?:plus|and|\\+)\\s+${num}\\s+(${UNIT_WORD})(?:\\s+(?:of\\s+)?(.*))?$`, 'i');
  const m = s.match(re);
  if (!m) return s;
  const [, q1raw, u1, ing1, q2raw, u2, ing2] = m;
  const e1 = unitEntry(u1); const e2 = unitEntry(u2);
  if (!e1 || !e2) return s;
  const q1 = parseNum(q1raw); const q2 = parseNum(q2raw);
  if (q1 === null || q2 === null) return s;
  const ingredient = (ing1 || ing2 || '').replace(/^of\s+/i, '').trim();
  if (!ingredient) return s;
  if (e1.ml && e2.ml) return `${fmt(q1 + q2 * e2.ml / e1.ml)} ${u1} ${ingredient}`;
  if (e1.massG && e2.massG) return `${fmt(q1 + q2 * e2.massG / e1.massG)} ${u1} ${ingredient}`;
  return s;
}

function parseNum(raw) {
  const t = raw.trim();
  const frac = t.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return +frac[1] / +frac[2];
  return numberValue(t);
}

const PREP_RE = /^(?:melted|softened|packed|lightly packed|firmly packed|loosely packed|sifted|unsifted|chopped|finely chopped|diced|minced|divided|cubed|grated|shredded|toasted|drained|beaten|lightly beaten|cold|chilled|warm|warmed|room temperature|at room temperature|optional|to taste|or more|plus more)\b[\w\s,()-]*$/i;

// Split at the last correction marker and merge the repaired slot back in.
function applyCorrection(s) {
  const markers = [...s.matchAll(CORRECTION_RE)];
  if (!markers.length) return s;
  const last = markers[markers.length - 1];
  const before = s.slice(0, last.index).replace(/[,\s]+$/, '').trim();
  let after = s.slice(last.index + last[0].length).replace(/^[,\s]+/, '').trim();
  after = after.replace(/^(?:make (?:that|it)|it'?s|it is|i want|i need|use)\s+/i, '').trim();
  if (!after) return before;            // "two cups flour, wait" → keep the draft
  // A prep note after a dash is not a correction: "2 tbsp butter -- melted",
  // "1 cup brown sugar -- packed", "butter, softened i mean melted".
  if (PREP_RE.test(after) && !slots(after).qty) return before;
  if (!before) return after;            // "actually two cups of flour"

  const d = slots(before);
  const c = slots(after);

  // The correction is a complete line on its own.
  if (c.qty && c.ingredient) return after;

  const qty = c.qty ?? d.qty;
  const unit = c.unit ?? (c.qty && !c.unit && d.unit ? d.unit : d.unit);
  const ingredient = c.ingredient || d.ingredient;
  return [qty, unit, ingredient].filter(Boolean).join(' ');
}

// Rough slot split of a fragment into quantity / unit / ingredient text.
function slots(fragment) {
  let rest = fragment.trim();
  let qty = null; let unit = null;
  const qtyRe = new RegExp(`^((?:${NUMBER_WORD_RE})(?:\\s+and\\s+${FRACTION_RE})?|${FRACTION_RE}|half|\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+|\\d+(?:\\.\\d+)?)\\b`, 'i');
  const qm = rest.match(qtyRe);
  // "a" / "an" alone only counts as a quantity when a unit follows
  if (qm && !(/^an?$/i.test(qm[1]) && !new RegExp(`^an?\\s+(?:\\w+\\s+)?${UNIT_WORD}\\b`, 'i').test(rest))) {
    qty = qm[1]; rest = rest.slice(qm[0].length).trim();
  }
  rest = rest.replace(/^(?:heaping|heaped|scant|level|rounded|whole|full)\s+/i, '');
  const um = rest.match(new RegExp(`^(${UNIT_WORD})\\b\\.?`, 'i'));
  if (um) { unit = um[1]; rest = rest.slice(um[0].length).trim(); }
  rest = rest.replace(/^of\s+(?:the\s+)?/i, '').replace(/^the\s+/i, '').trim();
  return { qty, unit, ingredient: rest || null };
}
