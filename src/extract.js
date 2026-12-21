/**
 * Span-based extractor for natural-language / dictated ingredient amounts.
 *
 * Input does not have to look like "<qty> <unit> <ingredient>":
 *
 *   "i'm going to need two hundred fifty grams of diced pecans for the pie"
 *   "peanut butter, 2 and a half cups"
 *   "a cup of sugar, no wait, brown sugar, make that two"
 *
 * Instead of rewriting the string into typed shape, this module finds the pieces wherever they are:
 *
 *   1. measures      quantity + unit spans anywhere ("a cup and a half", "two hundred fifty grams",
 *                    "1 lb 4 oz"), plus bare numbers and bare units
 *   2. mentions      spans that are a known ingredient name or alias (literal, plural-insensitive,
 *                    word-order-insensitive, space-insensitive, or one typo away)
 *   3. roles         every measure gets a role: the amount, part of a sum, a restatement in another unit,
 *                    a rejected value, a correction, the unit to convert INTO ("… in grams")
 *   4. hazards       whatever is left without a role or an explanation: a number nobody used, a second
 *                    ingredient, a multiplier, a homophone read as a number, number syntax we do not read
 *
 * The rule the whole module follows: evidence that the chosen reading does not account for is never
 * ignored. It is reported in `hazards`, and pipeline-a.js lowers the confidence or abstains.
 *
 * "Accounted for" is positive: within the clause that carries the amount and the ingredient, every number,
 * fraction, unit and content word has to be part of the amount, part of the matched name (or a known
 * descriptor of it), or recognised as something else (a temperature, a time, a purpose after "for"). A word
 * or number we merely do not know is unexplained:
 *   - a number that could be the quantity or scale it (a count next to the amount or of the food itself, a
 *     second amount or a later bare number with no joiner and no repair cue, a fraction "of" the amount) is a
 *     hazard that abstains;
 *   - a number that counts something unknown in another clause caps the confidence;
 *   - an unknown word behind the name is reported in `after` (it is probably the head noun), in front of it
 *     in `before`; a suffix ("-ed", "-ly") is not evidence that a word is a descriptor.
 *
 * It returns slots plus that evidence; pipeline-a.js turns it into grams and a confidence.
 * Browser-safe: no Node APIs, no dependencies.
 *
 * Word lists here are closed classes (number words, units, units of other things such as time and
 * temperature, function words, repair cues, measure modifiers, preparation descriptors). There is deliberately no list of "kitchen talk" to skip over:
 * an unknown content word next to the ingredient or the amount stays unexplained.
 */

// ─── Lexicon ─────────────────────────────────────────────────────────────────

// Lookup tables have no prototype, so "constructor" or "toString" are never number or unit words.
const dict = o => Object.assign(Object.create(null), o);

const ONES = dict({
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
});
const TENS = dict({ twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 });
const DENOM = dict({
  half: 2, halves: 2, halfs: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fourth: 4, fourths: 4,
  fifth: 5, fifths: 5, sixth: 6, sixths: 6, eighth: 8, eighths: 8, sixteenth: 16, sixteenths: 16,
});
// Speech-recognition homophones of number words. Only read as numbers at the start of a clause, and never with confidence.
const HOMOPHONE_NUM = dict({ too: 2, to: 2, tu: 2, for: 4, fore: 4, won: 1, ate: 8 });
// Words that scale an amount. We do not do that arithmetic, so their presence means "do not trust the amount".
const MULTIPLIERS = new Set(['double', 'doubled', 'doubling', 'triple', 'tripled', 'tripling', 'twice', 'thrice', 'quadruple', 'halve', 'halved', 'halving', 'times', 'x']);
// Denominators that can stand alone ("half cup", "quarter teaspoon").
const BARE_DENOM = new Set(['half', 'quarter', 'third', 'fourth', 'eighth']);

const VULGAR = dict({
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5',
  '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
});

const set = s => new Set(s.trim().split(/\s+/));

// Hesitations and hedges: dropped before anything else looks at the tokens.
const FILLERS = set(`um umm ummm uh uhh uhm er erm ah ahh eh hmm hm mm mmm oh ooh ugh hey yeah yep yup
  like basically okay ok alright alrighty so just maybe probably about around roughly approximately approx
  nearly almost exactly precisely kinda sorta lets literally honestly`);
const FILLER_PHRASES = [['you', 'know'], ['i', 'guess'], ['i', 'think'], ['let', 'me', 'see'], ['lets', 'see'],
  ['kind', 'of'], ['sort', 'of'], ['more', 'or', 'less'], ['give', 'or', 'take'], ['or', 'so']];

// Self-repair cues. Whatever follows one may replace what came before it.
const MARKERS = set(`no nope nah wait actually sorry oops whoops correction rather instead not meant nevermind wrong`);
const MARKER_PHRASES = [['i', 'mean'], ['scratch', 'that'], ['strike', 'that'], ['make', 'that'], ['make', 'it'],
  ['my', 'bad'], ['should', 'be'], ['change', 'that'], ['change', 'it'], ['never', 'mind'], ['hold', 'up']];

// Words allowed between a number and its unit ("a heaping tablespoon", "one more cup").
const UNIT_MODS = set(`heaping heaped scant level rounded generous good big large small full whole packed
  more extra additional overflowing little tiny huge us lg sm med xl jumbo`);

// Container / imprecise units we know we cannot convert.
const UNKNOWN_UNITS = set(`pinch pinches dash dashes handful handfuls splash splashes drop drops can cans jar jars
  package packages packet packets pack packs box boxes bag bags bunch bunches clove cloves slice slices piece pieces
  pc pcs ea each item items pkg pkgs pkt pkts env scoop scoops sprinkle knob pat pats glug drizzle smidge smidgen dollop dollops bottle bottles tin tins container
  containers sheet sheets leaf leaves sprig sprigs head heads bar bars square squares envelope envelopes sachet
  sachets shot shots glass glasses mug mugs bowl bowls spoon spoons spoonful spoonfuls block blocks loaf loaves
  batch batches lot lots bit bits touch hint tub tubs carton cartons serving servings portion portions part parts`);

// Units of things that are not an amount of food: time, temperature, length, and who it is for. A number in
// front of one of these is positively something else ("350 degrees", "20 minutes", "9 inch", "12 people").
const OTHER_MEASURES = set(`degree degrees fahrenheit celsius centigrade second seconds sec secs minute minutes min mins
  hour hours hr hrs day days week weeks inch inches cm mm people person persons`);
// Prepositions that introduce a purpose or a setting ("for 2 loaves", "at 350", "in 3 batches").
const PURPOSE_PREP = set(`for at in into per`);

// Spoken unit forms missing from units.json.
const EXTRA_UNITS = dict({
  tablespoonful: 'tablespoon', tablespoonfuls: 'tablespoon', teaspoonful: 'teaspoon', teaspoonfuls: 'teaspoon',
  cupful: 'cup', cupfuls: 'cup', gm: 'gram', gms: 'gram', grm: 'gram', grms: 'gram', kilo: 'kilogram', kilos: 'kilogram',
  kgs: 'kilogram', mls: 'milliliter', mil: 'milliliter', mils: 'milliliter', ozs: 'ounce', tbl: 'tablespoon',
  tbls: 'tablespoon', tblsp: 'tablespoon', tblsps: 'tablespoon', tbspn: 'tablespoon', tspn: 'teaspoon', cc: 'milliliter',
});

// Descriptors that do not change which ingredient is meant.
const DESCRIPTORS = set(`fresh dried frozen canned cooked raw cold warm hot melted softened unsalted salted whole ground
  chopped sliced diced minced packed sifted sieved heaping large small medium pure natural organic plain regular real
  normal ordinary standard usual basic classic uncooked unbleached bleached enriched good nice fine finely coarsely lightly firmly loosely toasted roasted room temperature lukewarm cool chilled boiling
  shredded grated crushed mashed peeled beaten ripe big little store bought homemade leftover unsifted level liquid
  extra some more lg sm med xl jumbo temp ka divided separated optional leveled levelled`);

// Function words (closed class) plus the everyday verbs of asking for something. Never part of an
// ingredient name on their own. Deliberately not a list of kitchen talk: unknown content words are left
// unexplained, and unexplained words lower the confidence.
const FUNCTION_WORDS = set(`a an the of some any my our your this that these those it its is are was were be been am im ive ill
  id wed youd i we you he she they me us them and or but if then than so because since while when where which who whom
  what whats how hows much many does do did will would can could should shall may might must need needs needed want
  wants wanted have has had got get gets give gimme add adds added adding use uses used using put puts putting take
  takes taking left measure measuring measured weigh
  weighs weighing convert converting says say said reads read calls call called tell tells show for in into to on at
  from with without by as up down out off over under here there now today tonight tomorrow please pls thanks thank
  total altogether all only going gonna gotta wanna making make doing done go goes comes come
  later again also too very really thats theres heres dont doesnt didnt cant wont isnt arent lets
  about tell know think guess see look looks first last next each every not no yes hold hang stop
  quick quickly slowly right still already always never usually sometimes okay way come came went
  asking asks wondering wonder trying try love like likes seems seem sounds sound believe ended end
  ones kind type itself ought obviously until before after during between through around across per plus minus equals equal`);
const CONNECTORS = set(`and also then plus again with`);
const PREP_CONTEXT = set(`for in into to on with onto`);
const PREP_DET = set(`the my this these a an some our that those your`);

// ─── Data ────────────────────────────────────────────────────────────────────

let U = null;          // units.json
let IDX = null;        // ingredient indexes
let UNIT_TYPO = null;  // unit spellings long enough to be typo targets
let FLOWER_IS_FLOUR = false;

const BAG_STOP = set(`and or the of with for in made a an one kind`);
const BAG_BREAK = set(`for in into to on with at from`);

function stem(w) {
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 4 && w.endsWith('oes')) return w.slice(0, -2);
  if (w.length > 4 && /(ch|sh|x|ss)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function fold(s) {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/['’`®"]/g, '');
}
const keyTokens = s => fold(s).match(/[a-z]+|\d+/g) ?? [];
const bagKey = toks => toks.filter(t => !BAG_STOP.has(t)).map(stem).sort().join(' ');
const setKey = toks => [...new Set(toks.filter(t => !BAG_STOP.has(t)).map(stem))].sort().join(' ');

export function setExtractData(ingredients, units, aliases) {
  U = units;
  const byName = new Map(ingredients.map(i => [i.name, i]));
  const exact = new Map(); const stemmed = new Map(); const bag = new Map(); const squash = new Map(); const bagSet = new Map();
  const prepTrigrams = new Set(); const singles = new Map();
  const vocab = new Map(); const solid = new Set();
  const numberish = new Map();
  const addTo = (map, key, name) => { if (key && !map.has(key)) map.set(key, name); };
  const add = (key, name, primary) => {
    const toks = keyTokens(key);
    if (!toks.length) return;
    const k = toks.join(' ');
    if (primary) exact.set(k, name); else addTo(exact, k, name);
    addTo(stemmed, toks.map(stem).join(' '), name);
    if (toks.length > 1) { addTo(bag, bagKey(toks), name); addTo(bagSet, setKey(toks), name); }
    else { if (!singles.has(name)) singles.set(name, []); singles.get(name).push(toks[0]); }
    for (let i = 1; i + 1 < toks.length; i++) if (BAG_BREAK.has(toks[i])) prepTrigrams.add(`${toks[i - 1]} ${toks[i]} ${toks[i + 1]}`);
    addTo(squash, toks.join(''), name);
    for (const t of toks) { vocab.set(t, (vocab.get(t) ?? 0) + 1); const st = stem(t); if (st !== t) vocab.set(st, (vocab.get(st) ?? 0) + 1); }
    if (toks.some(isNumberish) && (toks.length > 1 || /^\d+$/.test(k))) numberish.set(k, name);
  };
  // Canonical names first (they win ties in the looser indexes), then aliases
  // (which win the exact index, as they always have).
  const nameVocab = new Set();          // words that name a food: the canonical names up to their first bracket or comma
  for (const i of ingredients) {
    add(i.name, i.name, false);
    for (const t of keyTokens(i.name)) { solid.add(t); solid.add(stem(t)); }
    for (const t of keyTokens(i.name.split(/[(,;]/)[0])) nameVocab.add(stem(t));
  }
  for (const [alias, name] of Object.entries(aliases)) if (byName.has(name)) add(alias, name, true);
  // …except that a canonical name always resolves to itself (accent folding can make an alias collide with one).
  for (const i of ingredients) exact.set(keyTokens(i.name).join(' '), i.name);
  for (const [t, c] of vocab) if (c >= 3) solid.add(t);
  // Known misspellings listed as aliases ("butr" → Butter) stand for the ingredient's usual one-word name,
  // so they can also be read inside longer names ("peanut butr").
  const canonWord = new Map();
  for (const [, words] of singles) {
    const good = words.filter(w => solid.has(w)).sort((a, b) => (vocab.get(b) ?? 0) - (vocab.get(a) ?? 0))[0];
    if (good) for (const w of words) if (!solid.has(w)) canonWord.set(w, good);
  }
  const literal = new Map();
  FLOWER_IS_FLOUR = false;
  IDX = { literal, exact, stemmed, bag, bagSet, squash, vocab, solid, nameVocab, numberish, prepTrigrams, canonWord, typoCache: new Map() };

  // Names and aliases exactly as written (after the same string rewrites the input gets). A stretch of input
  // that is literally one of them resolves to it, whatever the looser indexes say. Aliases win over names;
  // of two aliases that only differ in accents or punctuation the plainly written one wins.
  for (const i of ingredients) literal.set(literalKey(rewriteInput(i.name).s), i.name);
  const fromAlias = new Set();
  for (const [alias, name] of Object.entries(aliases)) {
    if (!byName.has(name)) continue;
    const k = literalKey(rewriteInput(alias).s);
    if (!k || (fromAlias.has(k) && alias.toLowerCase() !== k)) continue;
    literal.set(k, name); fromAlias.add(k);
  }
  FLOWER_IS_FLOUR = !literal.has('flower') && !literal.has('flowers');

  UNIT_TYPO = Object.keys(units.lookup).map(k => k.toLowerCase()).filter(k => /^[a-z]{3,}$/.test(k));
  UNIT_TYPO = [...new Set(UNIT_TYPO)];
}

function isNumberish(t) {
  return /^\d+$/.test(t) || t in ONES || t in TENS || t in DENOM || t === 'cup' || t === 'hundred';
}

// ─── Small utilities ─────────────────────────────────────────────────────────

// Optimal-string-alignment distance with an early exit above `max`.
export { osa as editDistance, DESCRIPTORS, UNIT_MODS };
function osa(a, b, max) {
  const n = a.length; const m = b.length;
  if (Math.abs(n - m) > max) return max + 1;
  let prev2 = null; let prev = new Array(m + 1); let cur = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    cur[0] = i; let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v; if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur; cur = new Array(m + 1);
  }
  return prev[m];
}

let _canon = null;
function canonicalUnit(name) {
  if (!_canon) { _canon = new Map(); for (const e of Object.values(U.lookup)) if (!_canon.has(e.canonical)) _canon.set(e.canonical, e); }
  return _canon.get(name) ?? null;
}
// units.json lookup by exact key; never an inherited Object property
const unitEntry = k => (Object.hasOwn(U.lookup, k) ? U.lookup[k] : undefined);
const unitSize = e => e.ml ?? e.massG;
const sameDimension = (a, b) => (a.ml != null) === (b.ml != null);

// ─── Tokenizer ───────────────────────────────────────────────────────────────

// Longer inputs are cut: one amount of one ingredient does not need more, and it bounds the work per call.
export const MAX_INPUT_CHARS = 500;

// Decimal digits of other scripts ("٢", "२") to ASCII. Each script's digits are ten consecutive code
// points starting at its zero, so the value is the distance from the first digit of the run.
function asciiDigits(s) {
  return s.replace(/\p{Nd}/gu, ch => {
    if (ch >= '0' && ch <= '9') return ch;
    let cp = ch.codePointAt(0); let v = 0;
    while (v < 9 && /\p{Nd}/u.test(String.fromCodePoint(cp - 1))) { cp--; v++; }
    return String(v);
  });
}

// The string-level rewrites: returns the rewritten string and the names of the rewrites that changed it.
function rewriteInput(input) {
  const notes = [];
  const step = (next, note) => { if (next !== s) { s = next; if (note) notes.push(note); } };
  let s = String(input ?? '');
  if (s.length > MAX_INPUT_CHARS) { s = s.slice(0, MAX_INPUT_CHARS); notes.push('truncated'); }
  // vulgar fractions first: compatibility normalisation would turn "½" into "1⁄2"
  s = s.replace(/(\d)?\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (m, d, ch) => `${d ? d + ' ' : ' '}${VULGAR[ch]} `);
  // full-width and styled characters to plain ones, accents off, digits of any script to ASCII
  const plain = asciiDigits(s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\u2044/g, '/'));
  if (plain !== s) { if (/\d/.test(plain) && plain.replace(/\D/g, '') !== s.replace(/[^0-9]/g, '')) notes.push('unicode-digits'); s = plain; }
  s = s.replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/\b(?:fl\.?|fluid)\s*(?:oz\b\.?|ounces?\b)/gi, 'floz');
  // punctuation spoken to a dictation engine that wrote it out: "… flour period", "flour comma sifted"
  step(s.replace(/\s+(?:period|full stop)\s*$/i, '.').replace(/\s+comma\s+/gi, ', '), 'spoken-punctuation');
  // dictation splits "tablespoon" in two
  step(s.replace(/\b(tea|table)s?\s+spoon(s?)\b/gi, '$1spoon$2'), 'joined-unit');
  s = s.replace(/\b(?:double|zero)[\s-]+(?:zero|oh?)\b/gi, '00');
  // "flower" for "flour" is the one name homophone every dictation engine produces. Read it that way only
  // while nothing in the database is itself called "flower"; pipeline-a.js caps the confidence.
  if (FLOWER_IS_FLOUR) step(s.replace(/\bflower(s?)\b/gi, 'flour$1'), 'homophone-name');
  // Number syntax we do not read is marked "§" so that the amount next to it is not trusted:
  // a sign ("-2"), a second slash ("1/3/4"), letters between digits that are not a unit ("1e3").
  s = s.replace(/(^|[\s(,;:])[-−](?=\d)/g, '$1 § ');
  // "350°F", "180 °C", "350°", "350F", "180C": a temperature
  s = s.replace(/\s*°\s*(?:[fFcC]\b)?/g, ' degrees ').replace(/\b(\d{3})(?:[FC]|\s?[fF])\b/g, '$1 degrees ');
  // "1 /2 cup", "1/ 2 cup": a slash between two whole numbers is a fraction typed with a space
  // Only a proper kitchen fraction ("1 /2", "3/ 4", up to sixteenths); "11 /2" or "6 / 175 g" is something else and is not trusted.
  step(s.replace(/(^|[^\d.\/])(\d{1,4})(?:[ \t]+\/[ \t]*|\/[ \t]+)(\d{1,4})(?![\d.\/])/g,
    (m, pre, a, b) => (Number(a) < Number(b) && Number(b) <= 16 ? `${pre}${a}/${b}` : `${pre}${a} § ${b}`)), 'spaced-fraction');
  s = s.replace(/(\d\/\d+)\/(?=\d)/g, '$1 § ');
  // "1.5/2", "1/2.5": a slash next to a decimal is not a fraction we read
  s = s.replace(/(\.\d+)\/(?=\d)|(\d)\/(?=\d*\.\d)/g, '$1$2 § ');
  s = s.replace(/(\d)([a-zA-Z]+)(?=\d)/g, (m, d, w) => (unitEntry(w) ? m : `${d} § `));
  s = s.replace(/[×*]/g, ' x ');
  // a slash that is not inside a fraction separates alternatives: "175 g/6 oz", "salt/pepper"
  s = s.replace(/(?<!\d)\s*\/\s*|\s*\/\s*(?!\d)/g, ' or ');
  // "1,000 g"; "2,5 cups" (decimal comma); kitchen shorthand "2# butter"
  s = s.replace(/\b(\d{1,3}),(\d{3})\b(?![,.]\d)/g, '$1$2');
  step(s.replace(/(^|[^\d,.])(\d+),(\d{1,2})(?![\d,])/g, '$1$2.$3'), 'decimal-comma');
  s = s.replace(/(\d)\s*#/g, '$1 lb ');
  // a dash between numbers is a range or a mixed number ("2-3 cups", "1-1/2 cups"); any other dash, and an
  // ellipsis, only separates clauses
  s = s.replace(/(\d)\s*[-–—]\s*(?=\d)/g, '$1 ~ ');
  s = s.replace(/—|–|--+|\.\.\.+|…|\s-\s/g, ' ; ');
  s = s.replace(/(\w)'(\w)/g, '$1$2').replace(/['"]/g, ' ').replace(/&/g, ' and ');
  return { s, notes };
}

// How a stretch of the rewritten string is looked up in the literal alias index.
const literalKey = text => text.toLowerCase().replace(/\s+/g, ' ').trim();

// Returns { T, s, notes }: tokens, the rewritten string they index into, and the rewrites that were applied.
function tokenize(input) {
  const { s, notes } = rewriteInput(input);
  const T = [];
  const re = /\d+\/\d+|\d*\.\d+|\d+|[a-zA-Z]+|[,;:!?().+~§]/g;
  let m;
  while ((m = re.exec(s))) {
    const raw = m[0];
    const t = { raw, w: raw.toLowerCase(), s: m.index, e: m.index + raw.length };
    if (/^\d/.test(raw) || /^\.\d/.test(raw)) {
      t.type = 'num';
      if (raw.includes('/')) { const [a, b] = raw.split('/'); t.v = +b ? +a / +b : NaN; t.frac = true; }
      else { t.v = parseFloat(raw); t.int = /^\d+$/.test(raw); }
      if (!Number.isFinite(t.v) || raw.length > 9) { t.type = 'punct'; t.w = '§'; }
    } else if (/^[a-zA-Z]/.test(raw)) {
      t.type = 'word';
      // part of a hyphenated compound ("no-calorie", "sugar-free"): content, never a marker or a filler
      const pv = T[T.length - 1];
      if (pv && pv.type === 'word' && pv.e === t.s - 1 && s[pv.e] === '-') { pv.hy = true; t.hy = true; }
    } else t.type = 'punct';
    T.push(t);
  }
  return { T, s, notes };
}

// "one oh five", "two point oh five": "oh" between number words is a zero, anywhere else a hesitation.
function readOhAsZero(T) {
  const digit = t => t && t.type === 'word' && t.w in ONES && ONES[t.w] <= 9;
  for (let i = 1; i < T.length; i++) {
    if (T[i].w !== 'oh' && T[i].w !== 'o') continue;
    const afterPoint = T[i - 1].w === 'point';
    if ((afterPoint || digit(T[i - 1])) && (afterPoint || digit(T[i + 1]))) { T[i].w = 'zero'; T[i].oh = true; }
  }
}

function dropFillers(T, notes) {
  const out = [];
  let dropped = false;            // a filler was dropped since the last token that was kept
  let any = false;
  for (let i = 0; i < T.length; i++) {
    let skipped = false;
    for (const ph of FILLER_PHRASES) {
      if (ph.every((w, k) => T[i + k]?.w === w && !T[i + k].hy)) {
        i += ph.length - 1; skipped = true; break;
      }
    }
    if (!skipped && T[i].type === 'word' && !T[i].hy && FILLERS.has(T[i].w)) skipped = true;
    if (skipped) { dropped = true; any = true; continue; }
    // ", erm,": the second comma of a pair that only set off a filler collapses into the first
    if (T[i].w === ',' && out.length && out[out.length - 1].w === ',') { if (dropped) out[out.length - 1].hes = true; continue; }
    if (T[i].w === ',' && !out.length) continue;
    dropped = false;
    out.push(T[i]);
  }
  if (any) notes.push('filler');
  // A comma pair that only set off a hesitation between a number and its unit ("three, erm, tablespoons")
  // does not separate them.
  const numberTok = t => t && (t.type === 'num' || (t.type === 'word' && (t.w in ONES || t.w in TENS || t.w in DENOM || t.w === 'hundred')));
  const unitTok = t => t && t.type === 'word' && t.w.length > 1 && !!(unitEntry(t.w) ?? (t.w.endsWith('s') ? unitEntry(t.w.slice(0, -1)) : null) ?? EXTRA_UNITS[t.w]);
  return out.filter((t, i) => !(t.hes && numberTok(out[i - 1]) && unitTok(out[i + 1])));
}

// "hlaf a cup", "one eigth teaspoon": a misspelt number word, only when a unit follows the number.
const NUMBER_WORDS = [...Object.keys(ONES), ...Object.keys(TENS), ...Object.keys(DENOM), 'hundred', 'thousand'].filter(w => w.length >= 3);
function fixNumberTypos(T, notes) {
  const isNumWord = w => w in ONES || w in TENS || w in DENOM || w === 'hundred' || w === 'a' || w === 'an' || w === 'of' || w === 'and';
  const plainUnit = t => t && t.type === 'word' && t.w.length > 1 && !!(unitEntry(t.w) ?? (t.w.endsWith('s') ? unitEntry(t.w.slice(0, -1)) : null));
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.type !== 'word' || t.w.length < 4 || isNumWord(t.w) || IDX.vocab.has(t.w) || FUNCTION_WORDS.has(t.w) || DESCRIPTORS.has(t.w)
        || UNIT_MODS.has(t.w) || UNKNOWN_UNITS.has(t.w) || MULTIPLIERS.has(t.w) || plainUnit(t) || t.w in EXTRA_UNITS) continue;
    let j = i + 1; let steps = 0;
    while (steps < 3 && T[j] && T[j].type === 'word' && isNumWord(T[j].w)) { j++; steps++; }
    if (!plainUnit(T[j])) continue;
    const prevNum = i > 0 && (T[i - 1].type === 'num' || T[i - 1].w in ONES || T[i - 1].w === 'a' || T[i - 1].w === 'an');
    let best = null; let tie = false;
    for (const cand of NUMBER_WORDS) {
      if (osa(t.w, cand, 1) > 1) continue;
      const pref = (cand in DENOM) === prevNum ? 0 : 1;      // after a number expect a denominator, otherwise a count
      const val = c => (c in DENOM ? `/${DENOM[c]}` : String(ONES[c] ?? TENS[c] ?? c));
      if (!best || pref < best.pref) { best = { cand, pref }; tie = false; } else if (pref === best.pref && val(cand) !== val(best.cand)) tie = true;
    }
    // a misspelt whole number must stand directly in front of its unit or its fraction ("thre cups", "tow and a half
    // cups"); "weight of four tablespoons" is not "eight of four tablespoons"
    if (best && !(best.cand in DENOM) && !plainUnit(T[i + 1]) && T[i + 1]?.w !== 'and') continue;
    if (best && !tie) { t.w = best.cand; notes.push('number-typo'); }
  }
}

function markMarkers(T) {
  for (let i = 0; i < T.length; i++) {
    if (T[i].lock || T[i].hy) continue;
    if (MARKERS.has(T[i].w)) T[i].mark = true;
    for (const ph of MARKER_PHRASES) {
      if (ph.every((w, k) => T[i + k]?.w === w && !T[i + k].lock && !T[i + k].hy)) for (let k = 0; k < ph.length; k++) T[i + k].mark = true;
    }
  }
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

const W = (T, i) => (T[i] && T[i].type === 'word' && !T[i].lock ? T[i].w : null);
const isNum = (T, i) => T[i] && T[i].type === 'num' && !T[i].lock;

// "half", "a quarter", "three fourths", "one third", "1/2"
function parseFraction(T, i, allowBare) {
  if (isNum(T, i) && T[i].frac) return { v: T[i].v, end: i + 1, digits: true };
  const w = W(T, i);
  if (!w) {
    // "3 quarters"
    if (isNum(T, i) && T[i].int && T[i].v < 16 && W(T, i + 1) in DENOM && DENOM[W(T, i + 1)] > 2 && /s$/.test(W(T, i + 1))) {
      return { v: T[i].v / DENOM[T[i + 1].w], end: i + 2 };
    }
    return null;
  }
  if (w in DENOM && BARE_DENOM.has(w) && allowBare) return { v: 1 / DENOM[w], end: i + 1 };
  const w2 = W(T, i + 1);
  if ((w === 'a' || w === 'an' || w === 'one') && w2 in DENOM && !/s$/.test(w2)) return { v: 1 / DENOM[w2], end: i + 2 };
  if (w in ONES && ONES[w] >= 2 && ONES[w] <= 15 && w2 in DENOM && DENOM[w2] > 2) return { v: ONES[w] / DENOM[w2], end: i + 2 };
  return null;
}

// below one hundred: "twenty five", "seventeen", "five"
function parseSubHundred(T, i) {
  const w = W(T, i);
  if (w == null) return null;
  if (w in TENS) {
    const w2 = W(T, i + 1);
    if (w2 in ONES && ONES[w2] >= 1 && ONES[w2] <= 9) return { v: TENS[w] + ONES[w2], end: i + 2 };
    return { v: TENS[w], end: i + 1 };
  }
  if (w in ONES) return { v: ONES[w], end: i + 1 };
  return null;
}

// Digits spoken after "point": "five", "two five", "oh five", "5".
function pointDigits(T, j) {
  let digits = '';
  for (;; j++) {
    const w = W(T, j);
    if (w in ONES && ONES[w] <= 9) digits += ONES[w];
    else if (isNum(T, j) && T[j].int && !digits) { digits = T[j].raw; j++; break; }
    else break;
  }
  return digits ? { digits, end: j } : null;
}

// "a dozen and a half" → 18
function dozenAndHalf(T, end) {
  if (W(T, end) !== 'and') return 0;
  const j = W(T, end + 1) === 'a' ? end + 2 : end + 1;
  return W(T, j) === 'half' && W(T, j + 1) !== 'dozen' && W(T, j + 1) !== 'a' && W(T, j + 1) !== 'of' && !unitAt(T, j + 1, true) ? j + 1 - end : 0;
}

// Whole numbers in words or digits, incl. "a hundred and twenty five", "one seventy five", "one point five".
function parseCardinal(T, i) {
  if (isNum(T, i)) {
    const t = T[i];
    let v = t.v; let end = i + 1;
    if (t.frac) return null;
    if (t.int && W(T, end) === 'hundred') { v *= 100; end++; } else if (t.int && W(T, end) === 'thousand') { v *= 1000; end++; }
    else if (t.int && W(T, end) === 'point') { const p = pointDigits(T, end + 1); if (p) return { v: parseFloat(`${v}.${p.digits}`), end: p.end, digits: true, int: false }; }
    else if (t.int && W(T, end) === 'dozen') { v *= 12; end++; const h = dozenAndHalf(T, end); if (h) { v += 6; end += h; } }
    return { v, end, digits: true, int: t.int };
  }
  const w = W(T, i);
  if (w == null) return null;
  let v = null; let end = i;
  if (w === 'point') {
    // "point five": only at the start of a clause, where no whole part can have come before it
    const p = clauseStart(T, i) ? pointDigits(T, i + 1) : null;
    return p ? { v: parseFloat(`0.${p.digits}`), end: p.end, int: false } : null;
  }
  if (w === 'hundred' && !(W(T, i - 1) in ONES)) { v = 1; end = i; } else
  if ((w === 'a' || w === 'one' || w === 'an') && (W(T, i + 1) === 'hundred' || W(T, i + 1) === 'thousand' || W(T, i + 1) === 'dozen')) {
    v = 1; end = i + 1;
  } else if (w === 'a' && W(T, i + 1) === 'couple') {
    return { v: 2, end: W(T, i + 2) === 'of' ? i + 3 : i + 2, int: true };
  } else {
    const sub = parseSubHundred(T, i);
    if (!sub) return null;
    v = sub.v; end = sub.end;
    // "one seventy five" → 175, "two fifty" → 250
    if (v >= 1 && v <= 9 && end === i + 1 && W(T, end) in TENS) {
      const rest = parseSubHundred(T, end);
      v = v * 100 + rest.v; end = rest.end;
      return { v, end, int: true };
    }
    // "one oh five" → 105
    if (v >= 1 && v <= 9 && end === i + 1 && T[end]?.oh && W(T, end + 1) in ONES && ONES[W(T, end + 1)] >= 1 && ONES[W(T, end + 1)] <= 9) {
      return { v: v * 100 + ONES[W(T, end + 1)], end: end + 2, int: true };
    }
  }
  if (W(T, end) === 'dozen') {
    v *= 12; end++;
    const h = dozenAndHalf(T, end); if (h) { v += 6; end += h; }
    return { v, end, int: true };
  }
  if (W(T, end) === 'thousand') {
    v *= 1000; end++;
    // "two thousand [and] five hundred [and] fifty"
    let j = end; if (W(T, j) === 'and') j++;
    let rest = parseSubHundred(T, j);
    if (rest && W(T, rest.end) === 'hundred') {
      v += rest.v * 100; end = rest.end + 1;
      j = end; if (W(T, j) === 'and') j++;
      rest = parseSubHundred(T, j);
    }
    if (rest && W(T, rest.end) !== 'hundred' && W(T, rest.end) !== 'thousand') { v += rest.v; end = rest.end; }
    return { v, end, int: true };
  }
  if (W(T, end) === 'hundred') {
    v *= 100; end++;
    let j = end; if (W(T, j) === 'and') j++;
    const rest = parseSubHundred(T, j);
    if (rest) { v += rest.v; end = rest.end; }
    if (W(T, end) === 'thousand') { v *= 1000; end++; }
    return { v, end, int: true };
  }
  // "one point five", "two point two five", "two point oh five"
  if (W(T, end) === 'point') {
    const p = pointDigits(T, end + 1);
    if (p) return { v: parseFloat(`${v}.${p.digits}`), end: p.end, int: false };
  }
  return { v, end, int: true };
}

// One quantity: fraction, whole number, or mixed ("two and a half", "1 1/2", "one and three quarters").
function parseSimpleQuantity(T, i) {
  const f = parseFraction(T, i, true);
  if (f) {
    let j = f.end; if (W(T, j) === 'a') j++;
    if (W(T, j) === 'dozen') return { v: f.v * 12, end: j + 1, kind: 'int', digits: f.digits };            // "half a dozen"
    return { ...f, kind: 'frac' };
  }
  const c = parseCardinal(T, i);
  if (!c) return null;
  const { v, end } = c;
  if (c.int) {
    // "1 1/2", "1 ~ 1/2", "1 1/2 dozen"
    let j = end; if (T[j]?.w === '~') j++;
    if (isNum(T, j) && T[j].frac && T[j].v < 1) {
      return W(T, j + 1) === 'dozen' ? { v: (v + T[j].v) * 12, end: j + 2, kind: 'int', digits: true } : { v: v + T[j].v, end: j + 1, kind: 'mixed', digits: c.digits };
    }
    if (W(T, end) === 'and') {
      const fr = parseFraction(T, end + 1, true);
      if (fr && fr.v < 1) return { v: v + fr.v, end: fr.end, kind: 'mixed', digits: c.digits };
    }
  }
  return { v, end, kind: c.int ? 'int' : 'dec', digits: c.digits };
}

// Any quantity, or a range of two ("2 to 3", "two or three", "1 1/2 - 2"), read as its midpoint.
function parseQuantity(T, i) {
  const a = parseSimpleQuantity(T, i);
  if (!a) return null;
  const sep = T[a.end];
  const between = sep?.w === 'and' && W(T, i - 1) === 'between';
  if (sep && !sep.lock && (sep.w === '~' || sep.w === 'to' || sep.w === 'or' || between)) {
    const b = parseSimpleQuantity(T, a.end + 1);
    if (b && b.v > a.v) return { v: (a.v + b.v) / 2, end: b.end, kind: 'range', digits: a.digits && b.digits, range: true };
  }
  return a;
}

// Start of the utterance or of a clause (after punctuation or a repair cue). Fillers are already gone.
function clauseStart(T, i) {
  return i === 0 || T[i - 1].type === 'punct' || !!T[i - 1].mark;
}

// ─── Units ───────────────────────────────────────────────────────────────────

function unitAt(T, i, afterQty) {
  const t = T[i];
  if (!t || t.type !== 'word' || t.lock) return null;
  let end = i + 1;
  const skipDot = () => { if (T[end]?.w === '.' && T[end].s === T[end - 1].e) end++; };
  if (t.raw.length === 1) {
    if (!afterQty) return null;
    const e = unitEntry(t.raw) ?? (/[tTcClL]/.test(t.raw) ? null : unitEntry(t.w));
    if (!e) return null;
    skipDot();
    return { entry: e, end };
  }
  const w = t.w;
  if (w === 'fl' || w === 'fluid') {
    let j = i + 1; if (T[j]?.w === '.') j++;
    const nx = T[j] && T[j].w !== 'fl' && T[j].w !== 'fluid' ? unitAt(T, j, true) : null;
    if (nx && nx.entry?.canonical === 'ounce') return { entry: canonicalUnit('fluid_ounce'), end: nx.end, typo: nx.typo };
  }
  // "Ts", "Cs": the plural of a one-letter unit keeps its capital ("T" is a tablespoon, "t" a teaspoon)
  let e = (/^[A-Za-z]s$/.test(t.raw) ? unitEntry(t.raw[0]) : null)
    ?? unitEntry(w) ?? unitEntry(t.raw) ?? (w.endsWith('s') ? unitEntry(w.slice(0, -1)) : null);
  if (!e && w in EXTRA_UNITS) e = canonicalUnit(EXTRA_UNITS[w]);
  if (e) { skipDot(); return { entry: e, end }; }
  if (UNKNOWN_UNITS.has(w)) return afterQty ? { unknown: true, end } : null;
  // Misspelt unit directly after a number: "2 tablspoons", "1 cuo", "3 cps"
  if (afterQty && w.length >= 2 && !IDX.vocab.has(w) && !FUNCTION_WORDS.has(w) && !DESCRIPTORS.has(w) && !(w in ONES) && !(w in DENOM)) {
    const max = w.length >= 7 ? 2 : 1;
    let best = null; let bestD = max + 1; let tie = false;
    const skel = x => x.replace(/[aeiou]/g, '').split('').sort().join('');
    const sk = skel(w);
    for (const cand of UNIT_TYPO) {
      if (w.length <= 3 && cand[0] !== w[0]) continue;
      // abbreviations drop vowels and swap letters: among equally close spellings prefer the same consonants
      const d = osa(w, cand, max) + (skel(cand) === sk ? 0 : 0.5);
      if (d > max + 0.5) continue;
      if (d < bestD) { best = cand; bestD = d; tie = false; }
      else if (d === bestD && best && unitEntry(cand).canonical !== unitEntry(best).canonical) tie = true;
    }
    if (best && !tie) { skipDot(); return { entry: unitEntry(best), end, typo: true }; }
  }
  return null;
}

function skipMods(T, j) {
  let k = j; let n = 0;
  while (n < 2 && W(T, k) && UNIT_MODS.has(T[k].w)) { k++; n++; }
  return k;
}

// "and a half" / "and half" / "and three quarters" after a unit, when no second unit follows.
function trailingFraction(T, j) {
  if (W(T, j) !== 'and' && W(T, j) !== 'plus') return null;
  const fr = parseFraction(T, j + 1, true);
  if (!fr || fr.v >= 1) return null;
  const k = skipMods(T, fr.end);
  if (unitAt(T, k, true) && !unitAt(T, k, true).unknown) return null;         // "and half cup" → a second measure
  if (W(T, fr.end) === 'a' || W(T, fr.end) === 'an' || W(T, fr.end) === 'of') {   // "and half a cup"
    const k2 = skipMods(T, fr.end + (W(T, fr.end) === 'of' && (W(T, fr.end + 1) === 'a' || W(T, fr.end + 1) === 'an') ? 2 : 1));
    const u2 = unitAt(T, k2, true);
    if (u2 && !u2.unknown && W(T, fr.end) !== 'of') return null;
    if (u2 && !u2.unknown && W(T, fr.end) === 'of' && k2 > fr.end + 1) return null;
  }
  return fr;
}

// A full measure starting at i, or null.
function parseMeasure(T, i) {
  let start = i; let additive = false;
  const twoWordAdd = (W(T, i) === 'an' && (W(T, i + 1) === 'additional' || W(T, i + 1) === 'extra')) || (W(T, i) === 'one' && W(T, i + 1) === 'more');
  if (W(T, i) === 'another' || twoWordAdd) {
    additive = true;
    const j = twoWordAdd ? i + 2 : i + 1;
    // "another cup"
    const k = skipMods(T, j);
    const u = unitAt(T, k, false);
    if (u && !u.unknown) return finish(T, { start, qty: 1, u, end: u.end, additive });
    i = j;
  }
  // "one heaping half cup": "one" is the article of a fractional measure
  if (W(T, i) === 'one' && UNIT_MODS.has(W(T, i + 1) ?? '')) {
    const k = skipMods(T, i + 1);
    const inner = parseFraction(T, k, true) ? parseMeasure(T, k) : null;
    if (inner && inner.unit && inner.qty < 1) return { ...inner, start, spoken: true };
  }
  const q = parseQuantity(T, i);
  if (q) {
    // "half a cup", "three quarters of a cup", "2/3 of a cup", "half of one cup"
    if (q.v < 1) {
      let j = q.end; if (W(T, j) === 'of') j++;
      if (j > q.end) {                                   // "half of cup", "two thirds of tablespoon"
        const u = unitAt(T, skipMods(T, j), true);
        if (u && !u.unknown) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits, range: q.range });
      }
      if (W(T, j) === 'a' || W(T, j) === 'an' || W(T, j) === 'one') {
        const k = skipMods(T, j + 1);
        const u = unitAt(T, k, true);
        if (u && !u.unknown) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits, range: q.range });
        if (u && u.unknown) return { start, end: u.end, qty: q.v, unknownUnit: true, unitWord: T[u.end - 1].w };
      }
    }
    const k = skipMods(T, q.end);
    const u = unitAt(T, k, true);
    if (u && u.unknown) return { start, end: u.end, qty: q.v, unknownUnit: true, unitWord: T[u.end - 1].w };
    if (u) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits, range: q.range });
    return null;
  }
  // Speech-recognition homophones ("too cups", "for tablespoons", "have a cup" for "half a cup"): mid-sentence
  // these are ordinary words ("went to the store for cups"), so they are read as numbers only where a
  // clause starts, and pipeline-a.js never reports them with confidence.
  const hw = W(T, i);
  const opening = clauseStart(T, i);
  if (opening && hw && hw in HOMOPHONE_NUM) {
    const k = skipMods(T, i + 1);
    const u = unitAt(T, k, false);
    // "to grams", "to ounces please" name the target of a conversion, not an amount
    const convertTarget = hw === 'to' && u && (u.end >= T.length || T[u.end].type === 'punct' || (FUNCTION_WORDS.has(T[u.end].w) && T[u.end].w !== 'of'));
    if (u && !u.unknown && !convertTarget) return finish(T, { start, qty: HOMOPHONE_NUM[hw], u, end: u.end, additive, spoken: true, homophone: true });
  }
  if (opening && hw === 'have' && (W(T, i + 1) === 'a' || W(T, i + 1) === 'an')) {
    const k = skipMods(T, i + 2);
    const u = unitAt(T, k, false);
    if (u && !u.unknown) return finish(T, { start, qty: 0.5, u, end: u.end, additive, spoken: true, homophone: true });
  }
  // "a cup", "a heaping tablespoon", "an ounce"
  if (W(T, i) === 'a' || W(T, i) === 'an') {
    const k = skipMods(T, i + 1);
    const u = unitAt(T, k, false) ?? (UNKNOWN_UNITS.has(W(T, k)) ? { unknown: true, end: k + 1 } : null);
    if (u && !u.unknown) return finish(T, { start, qty: 1, u, end: u.end, additive, spoken: true });
    if (u && u.unknown) return { start, end: u.end, qty: 1, unknownUnit: true, unitWord: T[u.end - 1].w, article: true };
  }
  return null;
}

function finish(T, m) {
  const out = { start: m.start, end: m.end, qty: m.qty, unit: m.u.entry, additive: m.additive, typoUnit: !!m.u.typo, spoken: !!m.spoken, homophone: !!m.homophone, range: !!m.range };
  const fr = trailingFraction(T, out.end);
  if (fr) { out.qty += fr.v; out.end = fr.end; out.compound = true; }
  // "one cup more", "half a cup extra"
  if (W(T, out.end) === 'more' || W(T, out.end) === 'extra') { out.additive = true; out.end++; }
  return out;
}

// A unit named as what to convert INTO ("in grams", "to ounces", "how many grams is…"), not as an amount.
function isTargetUnit(T, i) {
  let j = i - 1;
  while (j >= 0 && (T[j].w === 'the' || T[j].w === 'a' || T[j].w === 'an')) j--;
  return j >= 0 && T[j].type === 'word' && !T[j].lock && /^(in|to|into|as|many|much)$/.test(T[j].w);
}

function findMeasures(T) {
  const out = [];
  for (let i = 0; i < T.length;) {
    if (T[i].lock || T[i].type === 'punct') { i++; continue; }
    const m = parseMeasure(T, i);
    if (m && m.homophone && out.some(x => x.qty != null)) { i++; continue; }   // "… to grams" after a real amount
    if (m) { out.push(m); i = m.end; continue; }
    // bare unit ("cup of flour", "…, sorry, teaspoons", "cup and a half of cream cheese")
    let pd = i - 1; while (pd >= 0 && UNIT_MODS.has(T[pd].w)) pd--;
    const afterDeterminer = pd >= 0 && !T[pd].mark && /^(the|this|that|my|your|his|her|our)$/.test(T[pd].w);     // "the little cup" is an object
    if (T[i].type === 'word' && T[i].raw.length > 2 && !afterDeterminer) {
      const u = unitAt(T, i, false);
      if (u && !u.unknown) {
        // "cups" with no number cannot be an implied "one cup"
        const plural = !unitEntry(T[i].w) && !(T[i].w in EXTRA_UNITS) ? T[i].w.endsWith('s') : /[^s]s$/.test(T[i].w) && !!unitEntry(T[i].w.slice(0, -1));
        const b = { start: i, end: u.end, qty: null, unit: u.entry, bareUnit: true, plural, target: isTargetUnit(T, i) };
        const fr = b.target ? null : trailingFraction(T, b.end);
        if (fr) { b.qty = 1 + fr.v; b.end = fr.end; b.compound = true; }
        out.push(b); i = b.end; continue;
      }
    }
    // bare number ("…, make that two", "three eggs")
    const q = parseQuantity(T, i);
    // "the pecan one", "the homemade one": a pronoun, not a number
    const nx = T[i + 1]; const pv = T[i - 1];
    const pronounOne = T[i].w === 'one' && q && q.end === i + 1 && (!nx || nx.type === 'punct' || nx.mark) && pv && pv.type === 'word' && !pv.mark
      && !/^(its|is|to|was|be|only|says|say|need|want|use|add|have|put|of)$/.test(pv.w);
    const pointed = pv && /^(those|these|them|both|other|you|us)$/.test(pv.w);          // "those two", "you two"
    // "this one gets…", "the chocolate one for bread": a determiner, at most one word, then "one"
    const detOne = T[i].w === 'one' && q && q.end === i + 1 && pv && pv.type === 'word' && !pv.mark
      && (/^(this|that|which|the|another)$/.test(pv.w) || (/^(the|this|that)$/.test(T[i - 2]?.w ?? '') && !FUNCTION_WORDS.has(pv.w) && !unitAt(T, i - 1, true)));
    // "the third time", "my fourth try": an ordinal. Any other bare "third" / "quarter" is a fraction of something.
    const ordinal = q && q.kind === 'frac' && !T[i].frac && q.end === i + 1 && T[i].w !== 'half' && pv && /^(the|my|this|that|your|our|his|her|a|every|each)$/.test(pv.w);
    if (q && !pronounOne && !detOne && !pointed && !ordinal) {
      out.push({ start: i, end: q.end, qty: q.v, unit: null, bareQty: true, spoken: !q.digits, range: !!q.range });
      i = q.end; continue;
    }
    i++;
  }
  return out;
}

// ─── Ingredient mentions ─────────────────────────────────────────────────────

const TIER = { exact: 0, stem: 1, bag: 2, squash: 3, typo: 4, repair: 2 };

function lookupWindow(words) {
  const k = words.join(' ');
  let name = IDX.exact.get(k);
  if (name) return { name, tier: 'exact' };
  name = IDX.stemmed.get(words.map(stem).join(' '));
  if (name) return { name, tier: 'stem' };
  // The order-insensitive indexes drop "and" / "or", so "milk or butter" would read as "butter milk". A
  // coordinating conjunction inside a window means a list; only a literal alias (above) may contain one.
  if (words.length > 1 && !BAG_STOP.has(words[0]) && !BAG_STOP.has(words[words.length - 1])
      && !words.includes('and') && !words.includes('or')
      && !words.some((w, k) => BAG_BREAK.has(w) && !IDX.prepTrigrams.has(`${words[k - 1]} ${w} ${words[k + 1]}`))) {
    name = IDX.bag.get(bagKey(words));
    if (name) return { name, tier: 'bag' };
    name = IDX.squash.get(words.join(''));
    if (name) return { name, tier: 'squash' };
  }
  return null;
}

function typoCandidates(w) {
  if (IDX.typoCache.has(w)) return IDX.typoCache.get(w);
  let out = [];
  if ((w.length >= 3 && !IDX.solid.has(w)) || IDX.canonWord.has(w)) {
    const max = w.length >= 8 ? 2 : 1;
    const scored = [];
    for (const [v, count] of IDX.vocab) {
      if (v.length < 3 || !IDX.solid.has(v)) continue;
      const d = osa(w, v, max);
      if (d <= max) scored.push([d, -count, v]);
    }
    scored.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    out = scored.slice(0, 4).map(x => ({ w: x[2], d: x[0] }));
    const canon = IDX.canonWord.get(w);
    if (canon && !out.some(x => x.w === canon)) out.unshift({ w: canon, d: 1 });
  }
  if (IDX.typoCache.size > 5000) IDX.typoCache.clear();
  IDX.typoCache.set(w, out);
  return out;
}

// "temerature", "choped": an unknown word one slip away from a descriptor is that descriptor.
function misspeltDescriptor(w) {
  if (w.length < 6 || IDX.vocab.has(w)) return false;
  const max = w.length >= 9 ? 2 : 1;
  for (const d of DESCRIPTORS) if (d.length >= 6 && osa(w, d, max) <= max) return true;
  return false;
}

const MAXN = 10;

function findMentions(T, free, inMeasure, s) {
  const mentions = [];
  const n = T.length;
  const wordOk = i => free[i] && T[i].type === 'word';
  for (let i = 0; i < n;) {
    if (!(free[i] && (T[i].type === 'word' || (T[i].type === 'num' && T[i].lock)))) { i++; continue; }
    let best = null;
    const consider = (end, hit, len, typos, wordsUsed, literal = false) => {
      const cand = { start: i, end, name: hit.name, tier: typos ? 'typo' : hit.tier, typos: typos ?? 0, len, words: wordsUsed, literal };
      if (!best || cand.len > best.len || (cand.len === best.len && (TIER[cand.tier] < TIER[best.tier] || (literal && !best.literal)))) best = cand;
    };
    // The input text itself, punctuation included, is an alias or a name ("conf. sugar", "gf 1:1 flour").
    for (let j = i, len = 0; j < n && j < i + 12; j++) {
      const t = T[j];
      if (t.type === 'punct' && !t.lock) { if (t.w === '§') break; continue; }
      if (!free[j]) break;
      len++;
      const dot = T[j + 1]?.w === '.' && T[j + 1].s === t.e ? 1 : 0;      // "p.b."
      for (let d = dot; d >= 0; d--) {
        const name = IDX.literal.get(literalKey(s.slice(T[i].s, T[j + d].e)));
        if (name) { consider(j + d + 1, { name, tier: 'exact' }, len, 0, keyTokens(s.slice(T[i].s, T[j + d].e)), true); break; }
      }
    }
    // Contiguous windows (parentheses are transparent).
    const words = []; const idxs = []; let depth = 0;
    for (let j = i; j < n && words.length < MAXN; j++) {
      const t = T[j];
      if (t.w === '(' || t.w === ')') { depth += t.w === '(' ? 1 : -1; if (words.length) continue; else break; }
      if (t.w === ',' && depth > 0) continue;
      if (!free[j] || (t.type !== 'word' && !(t.type === 'num' && t.lock))) break;
      words.push(t.w); idxs.push(j);
      const hit = lookupWindow(words);
      if (hit) consider(j + 1, hit, words.length, 0, words.slice());
    }
    // One-typo-away windows, only when they would beat what we have.
    {
      const maxLen = Math.min(words.length, 6);
      for (let len = maxLen; len >= 1 && (!best || len > best.len); len--) {
        const slots = []; let unknown = 0; let combos = 1;
        for (let k = 0; k < len; k++) {
          const w = words[k];
          const alts = [{ w, d: 0 }];
          if (!IDX.solid.has(w) && !FUNCTION_WORDS.has(w) && !DESCRIPTORS.has(w)) { const c = typoCandidates(w); if (c.length) { unknown++; alts.push(...c); } }
          slots.push(alts); combos *= alts.length;
        }
        if (!unknown || combos > 64) continue;
        const hits = [];
        const walk = (k, acc, typos, dist) => {
          if (k === len) {
            if (!typos) return;
            const hit = lookupWindow(acc);
            if (hit) hits.push({ hit, typos, dist, acc });
            return;
          }
          for (const a of slots[k]) walk(k + 1, [...acc, a.w], typos + (a.d ? 1 : 0), dist + a.d);
        };
        walk(0, [], 0, 0);
        if (!hits.length) continue;
        const minDist = Math.min(...hits.map(h => h.dist));
        const top = hits.filter(h => h.dist === minDist);
        const found = top[0];
        const ambiguous = new Set(top.map(h => h.hit.name)).size > 1;
        // a short word with every letter in doubt is only "corrected" right next to the amount, and only one way
        if (found.typos === len && words.slice(0, len).some(x => x.length < 4)) {
          let p = i - 1; while (p > 0 && (T[p].w === 'of' || DESCRIPTORS.has(T[p].w))) p--;      // "2 cups of cold butor"
          const attached = (p >= 0 && p < i && inMeasure[p]) || (i > 0 && inMeasure[i - 1]) || inMeasure[idxs[len - 1] + 1];
          if (!attached || ambiguous || len > 1) continue;
        }
        consider(idxs[len - 1] + 1, found.hit, len, found.typos, found.acc);
        best.allTypo = found.typos === len; best.ambiguous = ambiguous;
        // the word that had to be respelt is short enough to be another real word ("cookie batter" → "cookie butter")
        best.shortFix = found.acc.some((w, k) => w !== words[k] && words[k].length < 7);
        break;
      }
    }
    if (best) { mentions.push(best); i = best.end; } else i++;
  }
  return mentions;
}

// ─── Main ────────────────────────────────────────────────────────────────────

// Index of the word in front of a mention, skipping one size word ("a jumbo egg").
const SIZE_WORDS = set(`jumbo xl large lg medium med small sm`);
const articleBefore = (T, start) => (SIZE_WORDS.has(T[start - 1]?.w) ? start - 2 : start - 1);

export function extract(input) {
  const tk = tokenize(input);
  const s = tk.s;
  const notes = tk.notes;               // rewrites applied to the input (→ debug.normalizeSteps)
  readOhAsZero(tk.T);
  const T = dropFillers(tk.T, notes);
  fixNumberTypos(T, notes);
  const n = T.length;
  const signals = [];                   // what kind of reading this was
  const hazards = [];                   // evidence the reading leaves unexplained (→ confidence caps)
  const hazard = h => { if (!hazards.includes(h)) hazards.push(h); };

  // Ingredient names that contain number or unit words ("half and half", "00 flour", "six grain blend",
  // "gram flour", "1:1 flour") are protected before any quantity parsing.
  const amountWord = t => t.type === 'num' || (t.type === 'word' && (isNumberish(t.w) || !!unitEntry(t.w) || t.w === 'dozen'));
  const prevIsNumber = i => i > 0 && (T[i - 1].type === 'num' || (T[i - 1].type === 'word' && (T[i - 1].w in ONES || T[i - 1].w in TENS || T[i - 1].w in DENOM || T[i - 1].w === 'a' || T[i - 1].w === 'an')));
  for (let i = 0; i < n; i++) {
    if (T[i].type === 'punct' || T[i].lock) continue;
    let locked = false;
    for (let len = Math.min(8, n - i); len >= 1 && !locked; len--) {
      const win = T.slice(i, i + len);
      const last = win[len - 1];
      if (last.type === 'punct' || win.some(t => t.lock)) continue;
      const folded = !win.some(t => t.type === 'punct') && IDX.numberish.has(win.map(t => t.w).join(' '));
      const lit = !folded && win.some(amountWord) && IDX.literal.has(literalKey(s.slice(win[0].s, last.e)));
      if (!folded && !lit) continue;
      // a lone number, or a unit word right after a number, is part of a measure, not a name
      if (len === 1 && !(i > 0 && (T[i - 1].w === 'of' || T[i - 1].w === 'the' || unitAt(T, i - 1, true)))) continue;
      if (win[0].type === 'word' && unitEntry(win[0].w) && prevIsNumber(i)) continue;
      for (const t of win) t.lock = true;
      locked = true;
    }
  }

  markMarkers(T);
  const measuresRaw = findMeasures(T).filter(m => !T.slice(m.start, m.end).some(t => t.mark));

  // Tokens available to ingredient matching.
  const free = T.map(t => !t.mark && t.type !== 'punct');
  const inMeasure = new Array(n).fill(false);
  for (const m of measuresRaw) for (let i = m.start; i < m.end; i++) { free[i] = false; inMeasure[i] = true; }
  // …except tokens already claimed by a name ("half and half", "00 flour").
  for (let i = 0; i < n; i++) if (T[i].lock) { free[i] = true; inMeasure[i] = false; }

  const mentions = findMentions(T, free, inMeasure, s);
  // "pecans, diced" / "turbinado sugar, the raw sugar" / "coconut, toasted one": a name finished after a
  // comma. Accept the longer reading only when the combined words are exactly a known name.
  {
    const mentionAt = i => mentions.find(m => i >= m.start && i < m.end);
    const runWord = i => i < n && free[i] && T[i].type === 'word' && (!FUNCTION_WORDS.has(T[i].w) || T[i].w === 'and' || T[i].w === 'or');
    for (let c = 1; c < n - 1; c++) {
      if (T[c].w !== ',') continue;
      // left side: a mention, or a short run of unknown words, ending at the comma
      let left = mentions.find(m => m.end === c); let leftWords; let leftStart;
      if (left) { leftWords = left.words; leftStart = left.start; }
      else {
        let st = c; while (st > 0 && c - st < 3 && runWord(st - 1) && !mentionAt(st - 1) && !BAG_STOP.has(T[st - 1].w)) st--;
        if (st === c) continue;
        leftWords = T.slice(st, c).map(t => t.w); leftStart = st;
      }
      let a = c + 1; while (a < n && (T[a].w === 'the' || T[a].w === 'a' || T[a].w === 'an')) a++;
      let e = a; while (e - a < 5 && runWord(e) && !mentionAt(e)) e++;
      const next = mentions.find(m => m.start === e);
      const tries = [];
      if (next) tries.push([[...T.slice(a, e).map(t => t.w), ...next.words], next.end, next]);
      for (let k = e; k > a; k--) tries.push([T.slice(a, k).map(t => t.w), k, null]);
      for (const [extra, end, eaten] of tries) {
        if (BAG_STOP.has(extra[extra.length - 1]) && extra[extra.length - 1] !== 'kind' && extra[extra.length - 1] !== 'one') continue;
        if (extra.every(w => BAG_STOP.has(w))) continue;        // ", the one": adds nothing to the name
        // a conjunction may join descriptors ("carrots, cooked and pureed"), never a second name ("olives, and oil")
        if (eaten && (extra.includes('and') || extra.includes('or'))) continue;
        const ws = [...leftWords, ...extra];
        // ("pecans, finely chopped": an adverb in front of the descriptor is not part of any name)
        const plain = ws.filter(w => !(DESCRIPTORS.has(w) && w.endsWith('ly')));
        const name = IDX.bagSet.get(setKey(ws)) ?? IDX.bag.get(bagKey(ws)) ?? (plain.length < ws.length && plain.length > leftWords.length ? IDX.bagSet.get(setKey(plain)) ?? IDX.bag.get(bagKey(plain)) : undefined);
        if (!name) continue;
        // "rice, flour": two complete names on either side of a bare comma that would combine into a third thing
        // are a list, not "rice flour". A restatement of one of them ("sugar, brown sugar"; "fruit blend, yuletide
        // cheer") or a qualifier ("starter, the bread flour one") is still one name.
        if (left && eaten && extra.length === eaten.words.length && a === c + 1 && name !== left.name && name !== eaten.name
            && !/^(kind|one|ones|type|sort|variety|version)$/.test(T[eaten.end]?.w ?? '')) continue;
        const merged = { start: leftStart, end, name, tier: left?.tier === 'typo' ? 'typo' : 'bag', typos: left?.typos ?? 0, len: ws.length, words: ws };
        // "sugar, cinnamon": a bare word behind the comma that is not a descriptor completes the name ("flour, rye")
        // or starts a list we cannot see the rest of. One of two readings.
        merged.inverted = !!left && !eaten && a === c + 1 && name !== left.name && extra.some(w => !DESCRIPTORS.has(w) && w !== 'and' && w !== 'or')
          && !/^(kind|one|ones|type|sort|variety|version)$/.test(extra[extra.length - 1]);
        const drop = new Set([left, eaten].filter(Boolean));
        const kept = mentions.filter(m => !drop.has(m));
        mentions.length = 0; mentions.push(...kept, merged); mentions.sort((x, y) => x.start - y.start);
        break;
      }
    }
  }
  const inMention = new Array(n).fill(null);
  for (const m of mentions) for (let i = m.start; i < m.end; i++) inMention[i] = m;

  const markerBetween = (a, b) => { for (let i = a; i < b; i++) if (T[i]?.mark) return true; return false; };
  const prevWord = i => { let j = i - 1; while (j >= 0 && (T[j].w === 'the' || T[j].w === 'a' || T[j].w === 'an')) j--; return j; };
  const isNegated = start => {
    const j = prevWord(start);
    if (j < 0) return false;
    if (T[j].w === 'not') return true;
    if (T[j].w === 'no' && j === 0) return true;        // "no flour, …": nothing came before it that could be repaired
    if (T[j].w === 'of' && T[j - 1]?.w === 'instead') return true;
    // "don't use 1 cup", "do not add two cups": a negation, then at most one verb, then the amount
    if (/^(dont|never)$/.test(T[j].w) || (j > 0 && /^(dont|not|never)$/.test(T[j - 1].w) && T[j].type === 'word' && !inMeasure[j] && !inMention[j])) return true;
    // "two cups, sorry, i said three" / "2 cups, i said three, no it's two": a report of the mistake, not the new
    // value. That needs a repair cue somewhere and something said earlier that the report can be about.
    if (/^(said|read|wrote|thought|typed)$/.test(T[j].w) && T.some(t => t.mark) && T.slice(0, j).some((t, k) => t.mark || inMeasure[k]) && (j === 0 || /^(i|ive|id)$/.test(T[j - 1].w) || T[j - 1].mark || T[j - 1].type === 'punct')) return true;
    return false;
  };

  // ── Measures: tag restatements, merge sums, then let later values replace earlier ones ──
  const isFull = m => !!m.unit && m.qty != null && !m.unknownUnit;
  {
    let firstFull = null;
    for (const m of measuresRaw) {
      m.negated = isNegated(m.start);
      // "100 grams (about 3/4 cup)", "1 stick or 1/2 cup": the same amount again in another unit
      const pw = T[m.start - 1]?.w;
      if (isFull(m) && !m.negated && firstFull && (pw === '(' || pw === 'or') && m.unit !== firstFull.unit) m.restated = true;
      if (isFull(m) && !m.negated && !firstFull) firstFull = m;
    }
  }
  const groups = [];
  const mentionAt = i => mentions.find(x => i >= x.start && i < x.end);
  const lastMain = () => { for (let k = groups.length - 1; k >= 0; k--) if (!groups[k].restated) return groups[k]; return null; };
  for (const m of measuresRaw) {
    if (m.restated) { groups.push({ ...m }); continue; }
    let prev = lastMain();
    if (prev && prev === groups[groups.length - 1] && prev.bareQty && !prev.negated && !m.negated && isFull(m)) {
      const bw = T.slice(prev.end, m.start).map(t => t.w);
      if (bw.length === 1 && (bw[0] === 'plus' || bw[0] === '+' || (bw[0] === 'and' && prev.qty < 1 && m.qty < 1))) {
        // "a quarter plus a quarter tablespoon"
        m.qty += prev.qty; m.start = prev.start; m.sum = true; groups.pop(); prev = lastMain();
      } else if (Number.isInteger(prev.qty) && prev.qty >= 1 && !prev.range && !m.compound) {
        // "two 8 ounce packages", "1 (14-oz) can", "2 small 5 oz cans", "4 4 oz sticks": a count of containers of
        // a stated size. The container noun must be there: "2 8 oz cream cheese" is not read.
        const mods = bw.filter(w => w !== '(');
        const paren = bw[bw.length - 1] === '(' && T[m.end]?.w === ')';
        const c = m.end + (paren ? 1 : 0);
        const unitNoun = measuresRaw.find(x => x.bareUnit && x.start === c && !x.target);
        const noun = T[c]?.type === 'word' && !T[c].mark && ((UNKNOWN_UNITS.has(T[c].w) && (!mentionAt(c) || mentionAt(c).start === c)) || !!unitNoun);
        if (mods.length <= 2 && mods.every(w => UNIT_MODS.has(w)) && mods.length === bw.length - (paren ? 1 : 0) && noun) {
          for (let i = prev.end; i <= c; i++) if (!mentionAt(i)) inMeasure[i] = true;
          if (unitNoun) unitNoun.role = 'container';
          m.qty *= prev.qty; m.start = prev.start; m.counted = prev.qty > 1; groups.pop(); prev = lastMain();
          if (!mentionAt(c)) m.end = c + 1;
        }
      }
    }
    // "1 pkg (8 oz) cream cheese", "2 cans (15 oz) pumpkin": a count of containers, then their size in brackets
    if (prev && prev === groups[groups.length - 1] && prev.unknownUnit && !prev.article && !prev.negated && !m.negated && isFull(m) && !m.compound
        && Number.isInteger(prev.qty) && prev.qty >= 1 && m.start === prev.end + 1 && T[prev.end].w === '('
        // "2 cans (15 oz each)" multiplies; "2 cans (3 cups)" may be the total, so only a single container is taken as read
        && (T[m.end]?.w === 'each' || (T[m.end]?.w === ')' && prev.qty === 1))) {
      if (T[m.end].w === 'each') { inMeasure[m.end] = true; m.end++; }
      for (let i = prev.start; i < m.start; i++) inMeasure[i] = true;
      m.qty *= prev.qty; m.start = prev.start; m.counted = prev.qty > 1; groups.pop(); prev = lastMain();
    }
    // "(1 stick plus 2 tbsp)": a sum inside a restatement continues the restatement, not the amount before it
    const tail = groups[groups.length - 1];
    if (tail && tail.restated && isFull(tail) && m.start === tail.end + 1 && /^(plus|\+|and|minus|less)$/.test(T[tail.end].w)) prev = tail;
    if (prev && !m.negated && !prev.negated && isFull(m) && isFull(prev) && !markerBetween(prev.end, m.start)) {
      const idx = []; for (let i = prev.end; i < m.start; i++) if (T[i].w !== ',') idx.push(i);
      const bw = idx.map(i => T[i].w);
      const last = bw[bw.length - 1];
      const adjacent = m.start === prev.end;
      // everything between the two amounts, up to the joining word, is the ingredient's own name
      const namesOnly = idx.slice(0, -1).every(i => inMention[i] || T[i].w === 'of' || T[i].w === 'the');
      const plus = last === 'plus' || last === '+' || (bw.length > 0 && bw.length <= 3 && bw.every(w => CONNECTORS.has(w)) && bw.some(w => w === 'and' || w === 'plus'));
      const andAfterIngredient = last === 'and' && bw.length > 1 && namesOnly;
      const minus = (last === 'minus' || last === 'less') && (bw.length === 1 || namesOnly);
      const same = sameDimension(m.unit, prev.unit);
      const mentionAfter = mentions.some(x => x.start >= m.end && x.start <= m.end + 2);
      // "300 g flour + 200 g water": each amount has its own ingredient, so this is a list, not a sum
      // …unless both name the same one ("1 cup flour + 1/2 cup flour")
      const nameAfter = mentions.find(x => x.start >= m.end && x.start <= m.end + 2)?.name;
      const ownIngredients = mentionAfter && idx.some(i => inMention[i] && inMention[i].name !== nameAfter);
      const joined = !ownIngredients && ((adjacent && (!same || unitSize(m.unit) < unitSize(prev.unit))) || plus || m.additive || (andAfterIngredient && !mentionAfter));
      if ((minus && !ownIngredients) || joined) {
        // "1 cup plus 2 oz": a weight and a volume cannot be added without choosing the ingredient first
        if (!same) { prev.mixed = true; prev.end = m.end; continue; }
        const delta = m.qty * unitSize(m.unit) / unitSize(prev.unit);
        // "a cup minus two tablespoons", "1 cup less 2 tbsp", "a cup of flour minus two tablespoons"
        if (!minus || delta < prev.qty) {
          prev.qty += minus ? -delta : delta;
          prev.end = m.end; prev.sum = true; prev.typoUnit = prev.typoUnit || m.typoUnit;
          continue;
        }
      }
    }
    groups.push({ ...m });
  }

  // Punctuation or a repair cue between two token positions: they are in different clauses.
  const clauseBreak = (a, b) => { for (let i = Math.min(a, b); i < Math.max(a, b); i++) if (T[i].type === 'punct' || T[i].mark) return true; return false; };
  const sameClause = (x, y) => (x.start < y.start ? !clauseBreak(x.end, y.start) : !clauseBreak(y.end, x.start));
  const afterPurpose = g => { const j = prevWord(g.start); return j >= 0 && !T[j].mark && PURPOSE_PREP.has(T[j].w); };
  // What a number that is not the amount counts: a container or a noun right behind it.
  const countsNoun = g => g.unknownUnit || (g.bareQty && T[g.end]?.type === 'word' && !T[g.end].mark && !inMeasure[g.end]
    && (!!inMention[g.end] || !FUNCTION_WORDS.has(T[g.end].w)));
  const otherMeasure = g => g.bareQty && T[g.end]?.type === 'word' && !T[g.end].lock && OTHER_MEASURES.has(T[g.end].w);

  // "2 packages cream cheese, 8 oz each": the amount is per container. Multiply when exactly one whole-number
  // count is there to multiply by; otherwise the total is unknown.
  for (const m of groups) {
    const each = T[m.end];
    if (!isFull(m) || m.negated || m.restated || !each || each.mark || !/^(each|apiece)$/.test(each.w)) continue;
    const counts = groups.filter(g => g !== m && !g.negated && !g.article && g.qty != null && countsNoun(g) && !otherMeasure(g) && !afterPurpose(g));
    inMeasure[m.end] = true;
    if (counts.length === 1 && Number.isInteger(counts[0].qty) && counts[0].qty >= 1 && inMention[m.end + 1] == null) {
      m.qty *= counts[0].qty; m.counted = m.counted || counts[0].qty > 1; counts[0].role = 'count'; m.end++;
    } else m.eachOfUnknown = true;
  }

  // Walk the amounts in order. Each one ends up with a role; anything left without one is unexplained.
  const state = { qty: null, unit: null, group: null, implicitOne: false, corrected: false, unitCorrected: null, unitOnly: false, unknownUnit: false, typoUnit: false };
  let lastEnd = 0; let seenFull = false; let lastRejected = null;
  const anyFull = groups.some(g => isFull(g) && !g.negated && !g.restated);
  // g takes over from the current amount: a correction when a repair cue stands between them
  const sameUnit = (a, b) => (a == null || b == null ? a == b : a.canonical === b.canonical);
  // the same amount said again, possibly in another unit of the same kind ("3 tsp … 1 tbsp") or with no unit
  const sameAmount = (q1, u1, q2, u2) => {
    if (q1 == null || q2 == null) return false;
    if (u1 == null || u2 == null) return Math.abs(q1 - q2) < 1e-6;
    return sameDimension(u1, u2) && Math.abs(q1 * unitSize(u1) - q2 * unitSize(u2)) <= 0.02 * q2 * unitSize(u2);
  };
  // Nothing but multiplication / grouping syntax between two amounts.
  // (A comma counts only in front of the amount: "2, 3 cups". After it, "2 cups, one at a time" is another clause.)
  const touching = (g, amt) => {
    const [x, y] = g.start < amt.start ? [g, amt] : [amt, g];
    for (let i = x.end; i < y.start; i++) if (!/^(x|of|times|and|~|\(|\))$/.test(T[i].w) && !(T[i].w === ',' && g === x)) return false;
    return true;
  };
  const supersede = (g, marked) => {
    const old = state.group;
    if (!old || old === g) return;
    // the same amount again ("one fourth cup, a quarter cup") — but a bare number touching the amount ("4 4 oz",
    // "half of a half cup") or joined to it by "of" / "x" / "times" multiplies it
    const product = touching(old, g) && (old.bareQty || T.slice(old.end, g.start).some(t => /^(of|x|times)$/.test(t.w)));
    if (sameAmount(state.qty, state.unit, g.qty, g.unit) && !product) old.role = 'repeated';
    else if (marked) { old.role = 'corrected'; state.corrected = true; }
    else old.role = null;
  };
  for (const g of groups) {
    if (g.role === 'container' || g.role === 'count') continue;
    if (g.negated) { g.role = 'negated'; lastEnd = g.end; if (isFull(g)) lastRejected = g; continue; }
    if (g.restated) { g.role = 'restated'; lastEnd = g.end; continue; }
    if (g.bareUnit && g.target) { g.role = 'target'; continue; }
    const after = markerBetween(lastEnd, g.start) || (groups.some(x => x.negated && x.end <= g.start && x.end >= lastEnd));
    if (g.unknownUnit) {
      if (!seenFull) { supersede(g, after); state.qty = g.qty; state.unit = null; state.unknownUnit = true; state.unitWord = g.unitWord; state.group = g; }
    } else if (isFull(g) && seenFull && !after && state.group && isFull(state.group) && !state.unitCorrected && !sameDimension(g.unit, state.unit)) {
      // "250 grams flour, about two cups", "8 ounces of water which is a cup": a second amount in the other kind of
      // unit with no repair cue says the same thing again. pipeline-a.js checks that the two agree.
      g.role = 'restated'; g.loose = true;
    } else if (isFull(g)) {
      supersede(g, after);
      state.qty = g.qty; state.unit = g.unit; state.group = g; state.implicitOne = false; state.unknownUnit = false; state.unitOnly = false;
      state.unitCorrected = null; state.typoUnit = !!g.typoUnit; seenFull = true;
    } else if (g.bareUnit) {
      if (seenFull && after && state.unit) {
        // "three tablespoons, sorry, teaspoons"
        if (!sameUnit(state.unit, g.unit)) { state.unitCorrected = sameDimension(state.unit, g.unit) ? 'same' : 'cross'; state.unit = g.unit; state.corrected = true; state.unknownUnit = false; }
        g.role = 'merged';
      } else if (!anyFull && state.unit == null) {
        // "cup of flour": an implied "one"; only trusted at the start or before "of", and never for a plural
        const lead = g.start === 0 || T[g.end]?.w === 'of' || T.slice(0, g.start).every(t => UNIT_MODS.has(t.w));
        // "tsp to grams salt": a unit directly followed by the unit to convert into is a question with no amount
        const toTarget = /^(to|in|into)$/.test(T[g.end]?.w ?? '') && groups.some(x => x.bareUnit && x.target && x.start > g.end && x.start <= g.end + 2);
        // A number that is not directly in front of the unit (a full measure, above) is not its quantity:
        // "350 degrees, cup of flour" is one cup. The number stays behind as unexplained evidence.
        if (lead && !g.plural && !toTarget) { state.unit = g.unit; state.qty = 1; state.implicitOne = true; state.group = g; seenFull = true; }
        else if (lead && state.qty == null) { state.unit = g.unit; state.unitOnly = true; state.group = g; }    // "cups of flour, two"
      }
    } else if (g.bareQty) {
      const next = T[g.end];
      const nextOk = !next || next.type === 'punct' || next.mark || FUNCTION_WORDS.has(next.w) || inMention[g.end];
      if (state.unitOnly && state.qty == null) {
        state.qty = g.qty; state.unitOnly = false; seenFull = true; g.role = 'merged';
      } else if (seenFull && after && nextOk && !(state.unit == null)) {
        if (state.qty !== g.qty) { state.qty = g.qty; state.corrected = true; state.implicitOne = false; }
        g.role = 'merged';
      } else if (!seenFull && !anyFull && after && lastRejected && nextOk && state.group == null) {
        // "not 2 cups, 3" / "don't use 1 cup, use 2": the unit carries over from the amount that was rejected
        state.qty = g.qty; state.unit = lastRejected.unit; state.corrected = true; state.group = g; seenFull = true;
      } else if (!anyFull && !seenFull) {
        // A count ("three eggs") or a draft number that a later one replaces.
        const m = inMention[g.end] ?? inMention[skipMods(T, g.end)];
        if (m || state.qty == null || after) {
          supersede(g, after);
          state.qty = g.qty; state.unit = null; state.group = g;
        }
      } else if (!seenFull) {
        supersede(g, after);
        state.qty = g.qty; state.group = g;
      }
    }
    lastEnd = g.end;
  }
  if (state.unitOnly) { state.unit = null; state.group = null; }

  // ── Unexplained evidence around the amount ──
  const amount = state.group;
  // Every other number must be explained: positively something else (a temperature, a time, a purpose), the
  // amount said twice, or a correction (roles, above). "Unknown" is not "explained": what is left either could
  // be the quantity (it abstains) or counts something we do not know (it caps the confidence).
  for (const g of groups) {
    if (g === amount || g.role) continue;
    const near = !!amount && touching(g, amount);
    // a unit with no number: harmless when it repeats the amount's own unit or names another kind of unit (most
    // likely what to convert into: "1 cup sugar -- grams"), but another unit of the same kind said after the amount
    // with no repair cue ("a teaspoon, tablespoon of vanilla") may be a restart
    if (g.bareUnit) {
      const restart = amount?.unit && g.start > amount.start && !sameUnit(g.unit, amount.unit) && sameDimension(g.unit, amount.unit);
      hazard(restart ? 'unit-restart' : 'stray-unit'); continue;
    }
    if (g.article) continue;                              // "a bit", "a pinch": no number was said
    if (g.qty == null) continue;
    if (otherMeasure(g)) continue;                        // "350 degrees", "20 minutes", "12 people"
    const noun = countsNoun(g);
    if (!near && !noun && sameAmount(g.qty, g.unit ?? null, state.qty, state.unit)) continue;     // said twice
    if (near) { hazard('adjacent-number'); continue; }    // "2 8 oz", "half of 2 cups", "1 500 g"
    // a second full amount that no joiner, restatement or repair cue connects to the first
    if (isFull(g)) { hazard(amount && isFull(amount) ? 'second-amount' : 'leftover-number'); continue; }
    // "half the recipe", "a third of that": a stray fraction scales something
    if (g.qty < 1 && !g.unknownUnit) { hazard('multiplier'); continue; }
    if (!amount) { hazard('leftover-number'); continue; }
    if (noun) {
      // "for 2 loaves", "in 3 batches": a purpose. "2 packages cream cheese, 8 oz": how many of the thing itself.
      const ofFood = g.qty !== 1 && (!!inMention[g.end] || (g.unknownUnit && !!inMention[T[g.end]?.w === 'of' ? g.end + 1 : g.end]));
      if (g.unknownUnit && g.qty === 1 && !sameClause(g, amount)) continue;      // "1 can tomatoes, 14 oz"
      if (g.unknownUnit && afterPurpose(g)) continue;                            // "for 2 loaves", "in 3 batches"
      hazard(!afterPurpose(g) && (ofFood || sameClause(g, amount)) ? 'stray-count' : 'leftover-number');
      continue;
    }
    // a number with nothing behind it: after the amount it reads as a restart with no repair cue ("two cups… well,
    // two and a half"), in the amount's own clause it could be the quantity; earlier and apart it is a leftover
    hazard(g.start > amount.start || sameClause(g, amount) ? 'second-amount' : 'leftover-number');
  }
  if (groups.some(g => g.eachOfUnknown)) hazard('multiplier');
  // "4 sticks of butter (1 cup)": a restatement in the same kind of unit should agree with the amount
  for (const g of groups) {
    if (g.role !== 'restated' || !amount || !isFull(amount) || !sameDimension(g.unit, amount.unit)) continue;
    const ratio = (g.qty * unitSize(g.unit)) / (amount.qty * unitSize(amount.unit));
    if (ratio < 0.75 || ratio > 1.33) hazard('inconsistent-restatement');
  }
  if (groups.some(g => g.loose)) hazard('loose-restatement');
  if (amount?.mixed) hazard('mixed-units');
  if (amount?.range) hazard('range');
  if (amount?.counted) hazard('container-count');
  if (state.unitCorrected) hazard(state.unitCorrected === 'cross' ? 'unit-swap' : 'unit-correction');
  for (let i = 0; i < n; i++) {
    const t = T[i];
    if (t.w === '§') hazard('odd-number');
    else if (t.type === 'word' && !t.hy && !t.lock && !inMention[i] && MULTIPLIERS.has(t.w) && (t.w !== 'x' || T[i - 1]?.type === 'num' || T[i + 1]?.type === 'num')) hazard('multiplier');
  }
  // "at this point five cups": a number word left dangling in front of the amount
  if (amount && T[amount.start - 1]?.w === 'point' && !T[amount.start - 1].lock) hazard('leftover-number');
  // The input is one amount and nothing else (used for "<amount> <literal alias>" lines).
  const amountOnly = !!amount && T.every((t, i) => inMeasure[i] || (t.type === 'punct' && t.w !== '§'))
    && groups.every(g => g === amount || g.role === 'restated' || g.role === 'merged');
  if (groups.some(g => g.sum && g === state.group)) signals.push('compound-quantity');
  if (state.corrected) { signals.push('correction'); notes.push('correction'); }

  // ── Ingredient: corrections first, otherwise the mention attached to a measure ──
  const fullMeasures = groups.filter(g => g.qty != null || g.unit);
  const measureEndAt = new Set(fullMeasures.map(g => g.end));
  const measureStartAt = new Set(fullMeasures.map(g => g.start));
  const SKIP_AFTER = set('of the a an some that this my our those these');
  const LINK_BEFORE = set(`, : is are i we want need have got it says take use add im using adding its thats so then total
    about only like with of the for me give please weighing at in is was and how much many would be do does`);

  for (const m of mentions) {
    m.negated = isNegated(m.start);
    // follows a measure?
    let j = m.start - 1; let gap = 0;
    while (j >= 0 && !inMeasure[j] && gap < 3 && (SKIP_AFTER.has(T[j].w) || DESCRIPTORS.has(T[j].w) || UNKNOWN_UNITS.has(T[j].w))) { j--; gap++; }
    m.afterMeasure = j >= 0 && inMeasure[j] && measureEndAt.has(j + 1);
    // precedes a measure?
    j = m.end; gap = 0;
    while (j < n && !inMeasure[j] && gap < 5 && (LINK_BEFORE.has(T[j].w) || T[j].w === '(' || T[j].w === ')')) { j++; gap++; }
    m.beforeMeasure = j < n && inMeasure[j] && measureStartAt.has(j);
    // "for the frosting", "into the batter"
    const p2 = m.start - 1 >= 0 && PREP_DET.has(T[m.start - 1].w) ? m.start - 2 : m.start - 1;
    m.prep = p2 >= 0 && PREP_CONTEXT.has(T[p2].w) && !m.afterMeasure;
    // "yolks of three eggs": the thing counted is named first
    const gq = T[m.end]?.w === 'of' ? groups.find(g => g.bareQty && g.start === m.end + 1) : null;
    m.ofCount = !!(gq && inMention[gq.end]);
  }

  // Two different ingredient names with nothing between them ("almond milk", "raspberry jam") form one
  // noun phrase we have no entry for. English puts the head last, so the last one is the candidate and
  // the earlier ones count as unexplained modifiers.
  for (let k = 0; k + 1 < mentions.length; k++) {
    const a = mentions[k]; const b = mentions[k + 1];
    if (b.start === a.end && b.tier === 'typo' && b.allTypo && b.end - b.start === 1 && a.tier !== 'typo') {
      // "cream cheese softening": a guessed spelling stuck behind a real name is just a trailing word
      for (let i = b.start; i < b.end; i++) inMention[i] = null;
      mentions.splice(k + 1, 1); k--; continue;
    }
    if (b.start === a.end && a.name !== b.name && !a.negated && !b.negated) {
      a.nonHead = true; b.gluedPrev = a;
      b.afterMeasure = b.afterMeasure || a.afterMeasure; b.prep = b.prep || a.prep;
    }
  }
  // A one-word name that is a guessed spelling from end to end ("dear" → Pears) is the weakest evidence there
  // is: it counts only when no properly spelt ingredient is named anywhere in the input.
  if (mentions.some(m => m.tier !== 'typo' && !m.negated)) {
    for (let k = mentions.length - 1; k >= 0; k--) {
      const m = mentions[k];
      if (!(m.tier === 'typo' && m.allTypo && m.end - m.start === 1)) continue;
      inMention[m.start] = null; mentions.splice(k, 1);
    }
  }
  const markerRuns = [];          // [first, last] token index of each run of marker tokens
  for (let i = 0; i < n; i++) if (T[i].mark) { let j = i; while (T[j + 1]?.mark) j++; markerRuns.push([i, j]); i = j; }

  // Repair inside a name: "raisins packed, sorry, loose" / "hazelnut flour, sorry, spread" / "kosher salt, no, morton's".
  // The fragment after the marker is not an ingredient by itself; substituted into the previous mention it is.
  for (const [ms, me] of markerRuns) {
    const prevM = [...mentions].reverse().find(m => m.end <= ms && !m.negated && !m.nonHead && m.words);
    if (!prevM || T.slice(ms, me + 1).some(t => t.w === 'not')) continue;
    let a = me + 1; while (a < n && (T[a].type === 'punct' || SKIP_AFTER.has(T[a].w) || /^(its|thats|is|i|im|use|using)$/.test(T[a].w))) a++;
    let b = a; while (b < n && b - a < 3 && T[b].type === 'word' && free[b] && !inMention[b] && !inMeasure[b] && !FUNCTION_WORDS.has(T[b].w) && IDX.vocab.has(T[b].w)) b++;
    if (b === a) continue;
    if (b < n && T[b].type === 'word' && !T[b].mark && !FUNCTION_WORDS.has(T[b].w) && !inMeasure[b]) continue;   // fragment runs on into something else
    const F = T.slice(a, b).map(t => t.w); const P = prevM.words;
    const found = new Map();
    const tryWords = ws => { const hit = lookupWindow(ws); if (hit && hit.name !== prevM.name && !found.has(hit.name)) found.set(hit.name, ws); };
    for (let i = 0; i < P.length; i++) for (let j = i + 1; j <= P.length; j++) {
      if (j - i === P.length) continue;
      tryWords([...P.slice(0, i), ...F, ...P.slice(j)]);
    }
    tryWords([...F, ...P]); tryWords([...P, ...F]);
    if (found.size !== 1) continue;
    const [name, ws] = [...found][0];
    const rep = { start: a, end: b, name, tier: 'repair', typos: 0, len: ws.length, words: ws, negated: false,
      afterMeasure: prevM.afterMeasure, beforeMeasure: prevM.beforeMeasure, prep: false };
    mentions.push(rep); mentions.sort((x, y) => x.start - y.start);
    for (let i = a; i < b; i++) inMention[i] = rep;
  }

  const live = mentions.filter(m => !m.negated && !m.nonHead);
  const wordSet = m => new Set((m.words ?? []).filter(w => !BAG_STOP.has(w)).map(stem));
  const isSubset = (a, b) => { const A = wordSet(a); const B = wordSet(b); return A.size < B.size && [...A].every(w => B.has(w)); };
  const sharesWord = (a, b) => { const B = wordSet(b); return [...wordSet(a)].some(w => B.has(w)); };
  const glueChain = m => { const out = []; for (let x = m.gluedPrev; x; x = x.gluedPrev) out.push(x); return out; };
  let chosen = null; let viaCorrection = false; let byMarker = false;

  // "…, cream cheese i mean": a marker that closes the utterance points back at what was just said
  if (markerRuns.length) {
    const [ms, me] = markerRuns[markerRuns.length - 1];
    const closes = T.slice(me + 1).every(t => t.type === 'punct');
    const cand = closes ? live.find(m => m.end === ms) : null;
    if (cand && !T[ms - 1]?.mark && ['i', 'rather', 'instead', 'meant'].includes(T[ms].w) && live.some(m => m.end <= cand.start && m.name !== cand.name)) {
      chosen = cand; viaCorrection = true; byMarker = true;
    }
  }
  for (let k = markerRuns.length - 1; k >= 0 && !chosen; k--) {
    const at = markerRuns[k][1];
    const cand = live.find(m => m.start > at);
    if (!cand) continue;
    // "for the frosting" is a purpose, but "change it to sugar" is the correction itself
    const prepAt = PREP_DET.has(T[cand.start - 1]?.w) ? cand.start - 2 : cand.start - 1;
    if (cand.prep && prepAt !== at + 1) continue;
    // "sorry, 2 cups, honey hang on": the cue corrected the amount; a name further on that is not what that
    // amount is "of" is not the correction
    let amountBetween = false; for (let i = at + 1; i < cand.start; i++) if (inMeasure[i]) amountBetween = true;
    if (amountBetween && !cand.afterMeasure) continue;
    let extra = 0;
    for (let i = at + 1; i < cand.start; i++) {
      if (inMeasure[i] || T[i].type === 'punct' || FUNCTION_WORDS.has(T[i].w) || DESCRIPTORS.has(T[i].w)) continue;
      extra++;
    }
    if (extra > 2) continue;
    chosen = cand; byMarker = true;
    const replaced = live.filter(m => m.start < at && m.name !== cand.name);
    viaCorrection = replaced.length > 0;
    // Switching to a name that shares no word with the one it replaces ("milk … no sugar") can also be read as
    // a negation or an aside. A bare "no"/"not" directly in front of it, with no pause, is the weakest form.
    if (viaCorrection && !replaced.some(m => isSubset(m, cand) || isSubset(cand, m) || sharesWord(m, cand))) {
      const run = markerRuns[k];
      const bareNo = run[0] === run[1] && /^(no|not)$/.test(T[run[0]].w) && cand.start === at + 1;
      hazard(bareNo ? 'ambiguous-correction' : 'ingredient-switch');
    }
  }
  if (!chosen && live.length) {
    const score = m => (m.ofCount ? 4 : m.afterMeasure ? 3 : m.beforeMeasure ? 2 : 0) - (m.prep ? 2 : 0) - (m.tier === 'typo' ? 0.5 : 0);
    chosen = live.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && score(b) > 0) ? b : a));
    // "rolled oats, the king arthur rolled oats": a more specific restatement wins
    const sharper = live.filter(m => m !== chosen && m.name !== chosen.name && !m.prep && isSubset(chosen, m));
    if (sharper.length) chosen = sharper[sharper.length - 1];
    // a single all-typo word that is not attached to a measure is noise, not an ingredient
    if (chosen.tier === 'typo' && chosen.allTypo && !chosen.afterMeasure && !chosen.beforeMeasure && fullMeasures.length) chosen = null;
  }
  if (viaCorrection) { signals.push('correction'); notes.push('correction'); }

  // An unknown noun phrase sitting right after the amount ("350 grams of sunshine for my lemon cake")
  // is what is being measured; a known ingredient elsewhere in the sentence does not override it.
  let orphan = [];
  const orphanSpan = (() => {
    const g = state.group ?? fullMeasures[fullMeasures.length - 1];
    if (!g) return null;
    let a = g.end; while (a < n && (SKIP_AFTER.has(T[a].w) || DESCRIPTORS.has(T[a].w))) a++;
    if (a >= n || inMention[a] || T[a].type !== 'word' || T[a].mark || inMeasure[a]) return null;
    if (FUNCTION_WORDS.has(T[a].w) || UNIT_MODS.has(T[a].w)) return null;
    let b = a; while (b < n && T[b].type === 'word' && !T[b].mark && !inMeasure[b] && !inMention[b] && !FUNCTION_WORDS.has(T[b].w)) b++;
    if (b < n && inMention[b]) return null;      // unknown words glued to a known name are modifiers, handled below
    return [a, b];
  })();
  if (orphanSpan) orphan = T.slice(orphanSpan[0], orphanSpan[1]).map(t => t.w);
  if (orphanSpan && chosen && !byMarker && !chosen.afterMeasure && (!chosen.beforeMeasure || chosen.prep || chosen.tier === 'typo')) chosen = null;

  // Other, different ingredients that compete without a correction to settle it.
  let rivals = 0;
  if (chosen) {
    const sc = m => (m.ofCount ? 4 : m.afterMeasure ? 3 : m.beforeMeasure ? 2 : 0) - (m.prep ? 2 : 0);
    // "milk and honey", "flour or sugar", "each of flour and sugar": joined by a conjunction, with no amount of its own
    const coordinated = (a, b) => {
      const [x, y] = a.start < b.start ? [a, b] : [b, a];
      // nothing but a comma between two names ("rice, flour") is a list too
      // (the second name has to end the item: "baking powder, honey get down" goes on as a clause)
      const ends = !T[y.end] || T[y.end].type === 'punct' || T[y.end].w === 'and' || T[y.end].w === 'or';
      let joiner = y.start === x.end + 1 && T[x.end].w === ',' && ends;
      for (let i = x.end; i < y.start; i++) {
        if (/^(and|or|plus)$/.test(T[i].w) || (T[i].w === 'with' && !PREP_DET.has(T[i + 1]?.w))) joiner = true;
        else if (!(T[i].w === ',' || PREP_DET.has(T[i].w) || T[i].w === 'of' || inMention[i])) return false;
      }
      return joiner;
    };
    for (const m of live) {
      if (m === chosen || m.name === chosen.name) continue;
      if (isSubset(m, chosen) || isSubset(chosen, m)) continue;
      if (coordinated(m, chosen)) { rivals++; continue; }
      if (m.prep) continue;
      if (byMarker && m.start < chosen.start) continue;
      if (sc(m) >= sc(chosen) && sc(m) > 0) rivals++;
      else if (!chosen.gluedPrev || m.end > chosen.start || !glueChain(chosen).includes(m)) hazard('other-ingredient');
    }
    // "eggs, milk, 2 cups flour": two other ingredients listed side by side make the whole line a list
    const others = live.filter(m => m !== chosen && m.name !== chosen.name && !m.prep && !glueChain(chosen).includes(m));
    if (!rivals && others.some((a, i) => others.some((b, j) => j > i && a.name !== b.name && !isSubset(a, b) && !isSubset(b, a) && coordinated(a, b)))) rivals++;
  }

  // ── Evidence around the chosen mention ──
  // Words inside a hyphenated compound ("no-sugar-added") are part of the noun phrase whatever they are.
  const isBoundary = i => i < 0 || i >= n || T[i].type === 'punct' || T[i].mark || inMeasure[i]
    || (!T[i].hy && (FUNCTION_WORDS.has(T[i].w) || T[i].w === 'one'));
  let unitHead = false; let descriptors = []; let setOff = []; let postMod = []; let postName = [];
  let phrase = ''; let before = []; let after = []; let npStart = -1; let npEnd = -1; let glued = false; let qualifier = [];
  const typedShape = fullMeasures.length === 1 && fullMeasures[0].start === 0 && !T.some(t => t.mark) && !groups.some(g => g.negated);

  if (chosen) {
    let a = chosen.start; while (!isBoundary(a - 1) && !inMention[a - 1]) a--;
    let b = chosen.end; while (!isBoundary(b) && !inMention[b]) b++;
    // "cream of tartar", "essence of rose": "<name> of <something unknown>" is a different thing
    if (b === chosen.end && T[b]?.w === 'of' && !inMeasure[b]) {
      let c = b + 1; while (c < n && PREP_DET.has(T[c].w)) c++;
      if (c < n && T[c].type === 'word' && !isBoundary(c) && !inMention[c]) { b = c + 1; while (!isBoundary(b) && !inMention[b]) b++; }
    }
    // Adverbs in front ("finely", "freshly") and participles/adverbs behind ("softened", "dissolved", "gently")
    // describe preparation; they do not change which ingredient is meant.
    // Explained words: a known descriptor (or its misspelling), or a word of the matched database name itself,
    // give or take a slip ("coconut flakes unsweetened" → "Coconut (unsweetened, large flakes)").
    const ownWords = keyTokens(chosen.name).map(stem);
    const own = w => {
      const st = stem(w); const max = w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0;
      return ownWords.some(o => o === st || (max > 0 && Math.abs(o.length - st.length) <= max && osa(st, o, max) <= max)
        || (st.length >= 4 && o.length - st.length <= 2 && o.startsWith(st)));      // "powder" for "powdered"
    };
    const known = w => DESCRIPTORS.has(w) || misspeltDescriptor(w) || own(w);
    // "freshly grated", "thinly sliced": an adverb directly in front of a known descriptor modifies that word
    const adverbOf = i => /..ly$/.test(T[i].w) && T[i + 1]?.type === 'word' && (DESCRIPTORS.has(T[i + 1].w) || misspeltDescriptor(T[i + 1].w));
    before = T.slice(a, chosen.start).map(t => t.w).filter((w, k) => !known(w) && !adverbOf(a + k)
      && !(UNKNOWN_UNITS.has(w) && inMeasure[a + k - 1]));          // "8 oz package cream cheese"
    after = T.slice(chosen.end, b).map(t => t.w).filter((w, k) => !known(w) && !adverbOf(chosen.end + k) && w !== 'of' && !PREP_DET.has(w));
    // "rice and beans", "oil and vinegar", "rice with beans": a conjunction behind the name followed by a content
    // word we cannot explain is a second food, the same as two known names
    if (b < n && /^(and|or|with|&)$/.test(T[b].w) && !inMeasure[b]) {
      const c = b + 1;
      if (c < n && T[c].type === 'word' && !T[c].mark && !inMeasure[c] && !inMention[c] && !FUNCTION_WORDS.has(T[c].w)
          && !known(T[c].w) && !adverbOf(c)) after.push(T[c].w);
    }
    // "peanut butter cups", "butter sticks": a unit word with no role right behind the name is its head noun
    const strayUnit = groups.find(g => g.bareUnit && !g.role && g !== amount && g.start === chosen.end);
    unitHead = !!strayUnit;
    // The descriptors said with the name. In front of it ("chopped walnuts") they are the state it is measured in;
    // behind it, up to the next function word (so not "in a large bowl") or set off by a comma, bracket or dash
    // ("ginger ground", "ginger, ground", "ginger (ground)", "ginger - ground"), they may be what is done to it.
    descriptors = T.slice(a, chosen.start).map(t => t.w).filter(w => DESCRIPTORS.has(w));
    setOff = T.slice(chosen.end, b).map(t => t.w).filter(w => DESCRIPTORS.has(w));
    if (T[b] && /^[,(;:]$/.test(T[b].w)) {
      let c = b + 1; const run = [];
      while (c < n && T[c].type === 'word' && run.length < 4) { run.push(c); c++; }
      // the run has to end there: at the end of the input, at the closing bracket, or where the amount starts
      // ("flour, sifted, 2 cups"); "coconut, well, make that one cup" goes on with something else
      const closed = c >= n || (T[b].w === '(' && T[c].w === ')') || (T[c].w === ',' && c + 1 < n && inMeasure[c + 1])
        || (T[c].type === 'punct' && T.slice(c).every(t => t.type === 'punct'));
      const plain = run.every(i => !T[i].mark && !inMeasure[i] && !inMention[i] && (!FUNCTION_WORDS.has(T[i].w) || T[i].w === 'and' || T[i].w === 'or'));
      if (run.length && run.length <= 3 && closed && plain) {
        for (const i of run) {
          const w = T[i].w;
          if (DESCRIPTORS.has(w)) setOff.push(w);
          // unknown words set off behind the name: "butter, cubed" is preparation, but a word that names a food
          // in the database ("milk, soy") is more likely the kind of food
          else if (w !== 'and' && w !== 'or' && !known(w)) (IDX.nameVocab.has(stem(w)) ? postName : postMod).push(w);
        }
      }
    }
    // "milk, the oat kind", "sugar, the brown one": a qualifier added afterwards. When it resolved to a known name
    // the two were merged above; when it did not, it is an unexplained modifier like any other.
    {
      let c = b; if (T[c]?.w === ',') c++;
      if (c > b || c === chosen.end) {
        const from = c; while (c < n && PREP_DET.has(T[c].w)) c++;
        const q0 = c; while (c < n && c - q0 < 3 && T[c].type === 'word' && !T[c].mark && !inMeasure[c] && (inMention[c] || !FUNCTION_WORDS.has(T[c].w))) c++;
        if (c > q0 && c > from && c < n && !inMeasure[c] && /^(kind|one|ones|type|sort|variety|version)$/.test(T[c].w)) {
          qualifier = T.slice(q0, c).map(t => t.w).filter(w => !known(w)
            && !(chosen.words ?? []).some(x => stem(x) === stem(w)));      // "raisins, i mean loose, the loose ones"
        }
      }
    }
    let first = chosen;
    while (first.gluedPrev) { first = first.gluedPrev; before.unshift(...T.slice(first.start, first.end).map(t => t.w)); glued = true; }
    if (first !== chosen) { a = first.start; while (!isBoundary(a - 1) && !inMention[a - 1]) a--; before.unshift(...T.slice(a, first.start).map(t => t.w).filter(w => !DESCRIPTORS.has(w))); }
    npStart = a; npEnd = b;
    phrase = s.slice(T[npStart].s, T[npEnd - 1].e).toLowerCase();
  } else {
    // No known ingredient: hand the most plausible noun phrase to the fuzzy resolver.
    const g = state.group ?? fullMeasures[fullMeasures.length - 1];
    if (g) {
      let a = g.end; while (a < n && SKIP_AFTER.has(T[a].w)) a++;
      let b = a; while (!isBoundary(b)) b++;
      if (b > a) { npStart = a; npEnd = b; }
      else {
        // ingredient first: "<phrase>, 2 cups"
        const first = fullMeasures[0];
        let e = first.start; while (e > 0 && (T[e - 1].type === 'punct' || LINK_BEFORE.has(T[e - 1].w))) e--;
        let st = e; while (st > 0 && !isBoundary(st - 1)) st--;
        if (e > st) { npStart = st; npEnd = e; }
      }
    } else {
      // no measure at all: longest run of content words
      let bestLen = 0;
      for (let i = 0; i < n;) {
        if (isBoundary(i)) { i++; continue; }
        let j = i; while (!isBoundary(j)) j++;
        if (j - i > bestLen) { bestLen = j - i; npStart = i; npEnd = j; }
        i = j;
      }
    }
    if (npStart >= 0) phrase = s.slice(T[npStart].s, T[npEnd - 1].e).toLowerCase();
  }

  // Typed shape keeps the original behaviour: everything after the measure is the ingredient phrase.
  let typedPhrase = null;
  if (typedShape) {
    const g = fullMeasures[0];
    let a = g.end; while (a < n && (T[a].w === 'of' || (T[a].w === 'the' && T[a - 1]?.w === 'of') || T[a].w === '.')) a++;
    if (a < n) typedPhrase = s.slice(T[a].s).toLowerCase().replace(/\s+/g, ' ').replace(/[\s.?!,]+$/, '').trim();
    else typedPhrase = '';
  }

  if (groups.some(g => g === state.group && g.spoken)) { signals.push('spoken-number'); notes.push('number-word'); }
  if (chosen && (chosen.beforeMeasure && !chosen.afterMeasure)) signals.push('reorder');
  if (chosen && chosen.tier === 'typo') { signals.push('typo'); notes.push('spelling'); }
  if (chosen && chosen.tier === 'repair') { signals.push('correction'); notes.push('correction'); }
  if (state.typoUnit) { signals.push('typo-unit'); notes.push('unit-spelling'); }
  if (state.group?.homophone) { signals.push('homophone'); notes.push('homophone'); }
  if (notes.includes('truncated')) hazard('truncated');
  if (notes.includes('decimal-comma')) hazard('decimal-comma');
  if (notes.includes('spaced-fraction')) hazard('spaced-fraction');
  if (notes.includes('homophone-name')) hazard('homophone-name');

  return {
    quantity: state.qty,
    unit: state.unit,                      // units.json lookup entry or null
    unknownUnit: state.unknownUnit,
    unknownUnitWord: state.unknownUnit ? state.unitWord ?? null : null,
    implicitOne: state.implicitOne,
    typoUnit: state.typoUnit,
    homophone: !!state.group?.homophone,
    measureCount: fullMeasures.length,
    restated: groups.filter(g => g.role === 'restated').map(g => ({ qty: g.qty, unit: g.unit })),   // "(about 2 cups)"
    articleCount: !!chosen && state.qty == null && !fullMeasures.length && (chosen.words?.[0] === 'an' || chosen.words?.[0] === 'a' || /^(a|an)$/.test(T[articleBefore(T, chosen.start)]?.w ?? '')),
    mention: chosen,                       // { name, tier, typos, afterMeasure, beforeMeasure, prep } or null
    mentionText: chosen ? (chosen.tier === 'repair' ? chosen.words.join(' ') : s.slice(T[chosen.start].s, T[chosen.end - 1].e).toLowerCase()) : '',
    rivals,
    before, after, glued, orphan,          // unexplained words around the mention / after the amount
    qualifier,                             // "…, the oat kind": a qualifier added afterwards that matched no known name
    descriptors,                           // known descriptors in front of the name ("chopped walnuts")
    setOff,                                // known descriptors behind it ("ginger ground", "ginger, ground", "ginger (ground)")
    postMod,                               // unknown words set off behind the name ("butter, cubed")
    postName,                              // …that are words of database names ("milk, soy")
    unitHead,                              // a unit word with no role right behind the name ("peanut butter cups")
    phrase,                                // noun phrase around the mention (or best guess when there is none)
    typedShape, typedPhrase,
    tokens: n,
    signals: [...new Set(signals)],        // compound-quantity | correction | spoken-number | reorder | typo | typo-unit | homophone
    hazards,                               // see pipeline-a.js HAZARD_CAP
    amountOnly,
    steps: [...new Set(notes)],            // rewrites applied to the input
  };
}

// The amount in a text that is nothing but an amount ("2 cups", "1 lb 4 oz", "a dozen", "2 to 3 tbsp"), else null.
const AMOUNT_ONLY_OK = new Set(['range', 'decimal-comma']);
export function extractAmount(text) {
  const x = extract(text);
  if (!x.amountOnly || x.quantity == null || x.hazards.some(h => !AMOUNT_ONLY_OK.has(h))) return null;
  return { ...x, typedShape: true };
}
