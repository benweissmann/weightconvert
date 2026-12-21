/**
 * Span-based extractor for natural-language / dictated ingredient amounts.
 *
 * The original tokenizer assumes "<qty> <unit> <ingredient>" from the first
 * character. Spoken input does not look like that:
 *
 *   "i'm going to need two hundred fifty grams of diced pecans for the pie"
 *   "peanut butter, 2 and a half cups"
 *   "a cup of sugar, no wait, brown sugar, make that two"
 *
 * Instead of rewriting the string into typed shape, this module finds the
 * pieces wherever they are:
 *
 *   1. measures      quantity + unit spans anywhere ("a cup and a half",
 *                    "two hundred fifty grams", "1 lb 4 oz"), plus bare
 *                    numbers / bare units that only make sense as corrections
 *   2. mentions      spans that are a known ingredient name or alias
 *                    (exact, plural-insensitive, word-order-insensitive,
 *                    space-insensitive, or one typo away)
 *   3. corrections   later, non-negated values replace earlier ones
 *   4. evidence      what was left unexplained next to the chosen ingredient
 *
 * It returns slots plus the evidence; pipeline-a.js turns that into grams and
 * a confidence. Browser-safe: no Node APIs, no dependencies.
 */

// ─── Lexicon ─────────────────────────────────────────────────────────────────

const ONES = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS = { twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const DENOM = {
  half: 2, halves: 2, halfs: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fourth: 4, fourths: 4,
  fifth: 5, fifths: 5, sixth: 6, sixths: 6, eighth: 8, eighths: 8, sixteenth: 16, sixteenths: 16,
};
// Denominators that can stand alone ("half cup", "quarter teaspoon").
const HOMOPHONE_NUM = { too: 2, to: 2, tu: 2, for: 4, fore: 4, won: 1, ate: 8 };
const BARE_DENOM = new Set(['half', 'quarter', 'third', 'fourth', 'eighth']);

const VULGAR = {
  '½': '1/2', '⅓': '1/3', '⅔': '2/3', '¼': '1/4', '¾': '3/4', '⅕': '1/5', '⅖': '2/5', '⅗': '3/5', '⅘': '4/5',
  '⅙': '1/6', '⅚': '5/6', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8',
};

const set = s => new Set(s.trim().split(/\s+/));

// Hesitations and hedges: dropped before anything else looks at the tokens.
const FILLERS = set(`um umm ummm uh uhh uhm er erm ah ahh eh hmm hm mm mmm oh ooh ugh hey yeah yep yup
  like basically okay ok alright alrighty so just maybe probably about around roughly approximately approx
  nearly almost exactly precisely kinda sorta lets literally honestly`);
const FILLER_PHRASES = [['you', 'know'], ['i', 'guess'], ['i', 'think'], ['let', 'me', 'see'], ['lets', 'see'],
  ['kind', 'of'], ['sort', 'of'], ['more', 'or', 'less'], ['give', 'or', 'take'], ['or', 'so']];

// Self-repair cues. Whatever follows one may replace what came before it.
const MARKERS = set(`no nope nah wait actually sorry oops whoops correction rather instead not meant -- nevermind wrong`);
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

// Spoken unit forms missing from units.json.
const EXTRA_UNITS = {
  tablespoonful: 'tablespoon', tablespoonfuls: 'tablespoon', teaspoonful: 'teaspoon', teaspoonfuls: 'teaspoon',
  cupful: 'cup', cupfuls: 'cup', gm: 'gram', gms: 'gram', grm: 'gram', grms: 'gram', kilo: 'kilogram', kilos: 'kilogram',
  kgs: 'kilogram', mls: 'milliliter', mil: 'milliliter', mils: 'milliliter', ozs: 'ounce', tbl: 'tablespoon',
  tbls: 'tablespoon', tblsp: 'tablespoon', tblsps: 'tablespoon', tbspn: 'tablespoon', tspn: 'teaspoon', cc: 'milliliter',
};

// Descriptors that do not change which ingredient is meant.
const DESCRIPTORS = set(`fresh dried frozen canned cooked raw cold warm hot melted softened unsalted salted whole ground
  chopped sliced diced minced packed sifted sieved heaping large small medium pure natural organic plain regular real
  normal ordinary standard usual basic classic uncooked unbleached bleached enriched good nice fine finely coarsely lightly firmly loosely toasted roasted room temperature lukewarm cool chilled boiling
  shredded grated crushed mashed peeled beaten ripe big little store bought homemade leftover unsifted level liquid
  extra some more lg sm med xl jumbo temp ka`);

// Function words and wrapper vocabulary: never part of an ingredient name on their own.
const FUNCTION_WORDS = set(`a an the of some any my our your this that these those it its is are was were be been am im ive ill
  id wed youd i we you he she they me us them and or but if then than so because since while when where which who whom
  what whats how hows much many does do did will would can could should shall may might must need needs needed want
  wants wanted have has had got get gets give gimme add adds added adding use uses used using put puts putting take
  takes taking throw throwing toss tossing pour pouring stir stirring mix mixing mixed measure measuring measured weigh
  weighs weighing convert converting says say said reads read calls call called tell tells show for in into to on at
  from with without by as up down out off over under here there now today tonight tomorrow please pls thanks thank
  total altogether all only going gonna gotta wanna making make bake baking cook cooking doing done go goes comes come
  later again also too very really thats theres heres dont doesnt didnt cant wont isnt arent lets
  about tell know think guess see look looks first last next each every not no yes hold hang stop
  quick quickly slowly right still already always never usually sometimes okay way come came went
  asking asks wondering wonder trying try love like likes seems seem sounds sound believe ended end
  combine combining misread misheard ones kind type itself hurry ought obviously until before after during between through around across per plus minus equals equal`);
// Kitchen talk that is not an ingredient unless the ingredient index says so.
const NOISE_WORDS = set(`recipe grams gram weight worth amount time times second careful sweetie honey buddy bud kiddo
  sweetheart kids guys everybody everyone back away hands feet touch touching spill lick licking running leave alone
  minute sec moment bit little lot left bowl pan pot dish oven counter table chair kitchen thing stuff name card
  written handwriting grandma grandmas mom moms mother mothers family old double triple half halve batch loaf loaves
  cake cakes cookie cookies bread pie pies muffins dough batter frosting glaze filling crust topping sauce scale
  spoon cup morning night dinner breakfast lunch weekend birthday party garden store can box bag jar`);
const COMMON = new Set([...FUNCTION_WORDS, ...NOISE_WORDS]);
// A few of those are also ingredient vocabulary; the ingredient index wins when it matches.

const CONNECTORS = set(`and also then plus again with`);
const ENDEARMENTS = set(`honey sugar pumpkin peanut muffin cookie pudding dumpling sweet sweetie pea`);
const PREP_CONTEXT = set(`for in into to on with onto`);
const PREP_DET = set(`the my this these a an some our that those your`);

// ─── Data ────────────────────────────────────────────────────────────────────

let U = null;          // units.json
let IDX = null;        // ingredient indexes
let UNIT_TYPO = null;  // unit spellings long enough to be typo targets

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
  for (const i of ingredients) { add(i.name, i.name, false); for (const t of keyTokens(i.name)) { solid.add(t); solid.add(stem(t)); } }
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
  IDX = { byName, exact, stemmed, bag, bagSet, squash, vocab, solid, numberish, prepTrigrams, canonWord, typoCache: new Map() };

  UNIT_TYPO = Object.keys(units.lookup).map(k => k.toLowerCase()).filter(k => /^[a-z]{3,}$/.test(k));
  UNIT_TYPO = [...new Set(UNIT_TYPO)];
}

function isNumberish(t) {
  return /^\d+$/.test(t) || t in ONES || t in TENS || t in DENOM || t === 'cup' || t === 'hundred';
}

// ─── Small utilities ─────────────────────────────────────────────────────────

// Optimal-string-alignment distance with an early exit above `max`.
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
const unitSize = e => e.ml ?? e.massG;
const sameDimension = (a, b) => (a.ml != null) === (b.ml != null);

// ─── Tokenizer ───────────────────────────────────────────────────────────────

function tokenize(input) {
  let s = String(input ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/(\d)?\s*([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, (m, d, ch) => `${d ? d + ' ' : ' '}${VULGAR[ch]} `);
  s = s.replace(/[’‘`]/g, "'").replace(/[“”]/g, '"');
  s = s.replace(/\b(?:fl\.?|fluid)\s*(?:oz\b\.?|ounces?\b)/gi, 'floz');
  // speech-recognition splits and homophones
  s = s.replace(/\b(tea|table)s?\s+spoon(s?)\b/gi, '$1spoon$2').replace(/\bquart(?:er)?\s+her\b/gi, 'quarter')
    .replace(/\bflowers?\b/gi, 'flour').replace(/\bserial\b/gi, 'cereal')
    .replace(/\b(?:double|zero)[\s-]+(?:zero|oh?)\b/gi, '00');
  s = s.replace(/—|–|--+|\.\.\.+|…/g, ' -- ');
  s = s.replace(/\b(\d{1,3}),(\d{3})\b/g, '$1$2').replace(/(\d)\s*#/g, '$1 lb ');      // "1,000 g", kitchen shorthand "2# butter"
  s = s.replace(/(\d)\s*-\s*(?=\d)/g, '$1 ~ ');
  s = s.replace(/(\w)'(\w)/g, '$1$2').replace(/['"]/g, ' ').replace(/&/g, ' and ');

  const T = [];
  const re = /\d+\/\d+|\d*\.\d+|\d+|[a-zA-Z]+|--|[,;:!?().+~]/g;
  let m;
  while ((m = re.exec(s))) {
    const raw = m[0];
    const t = { raw, w: raw.toLowerCase(), s: m.index, e: m.index + raw.length };
    if (/^\d/.test(raw) || /^\.\d/.test(raw)) {
      t.type = 'num';
      if (raw.includes('/')) { const [a, b] = raw.split('/'); t.v = +b ? +a / +b : NaN; t.frac = true; }
      else { t.v = parseFloat(raw); t.int = /^\d+$/.test(raw); }
      if (!isFinite(t.v)) { t.type = 'punct'; }
    } else if (/^[a-zA-Z]/.test(raw)) t.type = 'word';
    else t.type = 'punct';
    T.push(t);
  }
  return { T, s };
}

function dropFillers(T) {
  const out = [];
  for (let i = 0; i < T.length; i++) {
    let skipped = false;
    for (const ph of FILLER_PHRASES) {
      if (ph.every((w, k) => T[i + k]?.w === w)) {
        i += ph.length - 1; skipped = true; break;
      }
    }
    if (skipped) continue;
    if (T[i].type === 'word' && FILLERS.has(T[i].w)) continue;
    out.push(T[i]);
  }
  // Commas that only separated fillers collapse into one.
  return out.filter((t, i) => !(t.w === ',' && (i === 0 || out[i - 1].w === ',')));
}

// "hlaf a cup", "one eigth teaspoon": a misspelt number word, only when a unit follows the number.
const NUMBER_WORDS = [...Object.keys(ONES), ...Object.keys(TENS), ...Object.keys(DENOM), 'hundred', 'thousand'].filter(w => w.length >= 3);
function fixNumberTypos(T) {
  const isNumWord = w => w in ONES || w in TENS || w in DENOM || w === 'hundred' || w === 'a' || w === 'an' || w === 'of' || w === 'and';
  const plainUnit = t => t && t.type === 'word' && t.w.length > 1 && !!(U.lookup[t.w] ?? (t.w.endsWith('s') ? U.lookup[t.w.slice(0, -1)] : null));
  for (let i = 0; i < T.length; i++) {
    const t = T[i];
    if (t.type !== 'word' || t.w.length < 4 || isNumWord(t.w) || IDX.vocab.has(t.w) || COMMON.has(t.w) || DESCRIPTORS.has(t.w)
        || UNIT_MODS.has(t.w) || UNKNOWN_UNITS.has(t.w) || plainUnit(t) || EXTRA_UNITS[t.w]) continue;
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
    if (best && !tie) { t.w = best.cand; t.numTypo = true; }
  }
}

function markMarkers(T) {
  for (let i = 0; i < T.length; i++) {
    if (T[i].lock) continue;
    if (MARKERS.has(T[i].w)) T[i].mark = true;
    for (const ph of MARKER_PHRASES) {
      if (ph.every((w, k) => T[i + k]?.w === w && !T[i + k].lock)) for (let k = 0; k < ph.length; k++) T[i + k].mark = true;
    }
  }
}

// ─── Numbers ─────────────────────────────────────────────────────────────────

const W = (T, i) => (T[i] && T[i].type === 'word' && !T[i].lock ? T[i].w : null);
const isNum = (T, i) => T[i] && T[i].type === 'num' && !T[i].lock;

// "half", "a quarter", "three fourths", "one third", "1/2"
function parseFraction(T, i, allowBare) {
  if (isNum(T, i) && T[i].frac) return { v: T[i].v, end: i + 1 };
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

// Whole numbers in words or digits, incl. "a hundred and twenty five", "one seventy five", "one point five".
function parseCardinal(T, i) {
  if (isNum(T, i)) {
    const t = T[i];
    let v = t.v; let end = i + 1;
    if (t.frac) return null;
    if (t.int && W(T, end) === 'hundred') { v *= 100; end++; } else if (t.int && W(T, end) === 'thousand') { v *= 1000; end++; }
    return { v, end, digits: true, int: t.int };
  }
  const w = W(T, i);
  if (w == null) return null;
  let v = null; let end = i;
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
  }
  if (W(T, end) === 'dozen') return { v: v * 12, end: end + 1, int: true };
  if (W(T, end) === 'thousand') {
    v *= 1000; end++;
    let j = end; if (W(T, j) === 'and') j++;
    const rest = parseCardinal(T, j);
    if (rest && !rest.digits && rest.v < 1000) { v += rest.v; end = rest.end; }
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
  // "one point five", "two point two five"
  if (W(T, end) === 'point') {
    let j = end + 1; let digits = '';
    while (W(T, j) in ONES && ONES[W(T, j)] <= 9) { digits += ONES[T[j].w]; j++; }
    if (digits) return { v: parseFloat(`${v}.${digits}`), end: j, int: false };
  }
  return { v, end, int: true };
}

// Any quantity: fraction, whole number, or mixed ("two and a half", "1 1/2", "one and three quarters").
function parseQuantity(T, i) {
  const f = parseFraction(T, i, true);
  if (f) {
    let j = f.end; if (W(T, j) === 'a') j++;
    if (W(T, j) === 'dozen') return { v: f.v * 12, end: j + 1, kind: 'int' };            // "half a dozen"
    return { ...f, kind: 'frac' };
  }
  const c = parseCardinal(T, i);
  if (!c) return null;
  let { v, end } = c;
  if (c.int) {
    // "1 1/2", "1 ~ 1/2"
    let j = end; if (T[j]?.w === '~') j++;
    if (isNum(T, j) && T[j].frac && T[j].v < 1) return { v: v + T[j].v, end: j + 1, kind: 'mixed' };
    if (W(T, end) === 'and') {
      const fr = parseFraction(T, end + 1, true);
      if (fr && fr.v < 1) return { v: v + fr.v, end: fr.end, kind: 'mixed' };
    }
    // digits range "2 to 3" (typed): midpoint, as before
    if (c.digits && (W(T, end) === 'to' || T[end]?.w === '~') && isNum(T, end + 1) && !T[end + 1].frac && T[end + 1].v > v) {
      return { v: (v + T[end + 1].v) / 2, end: end + 2, kind: 'range' };
    }
  }
  return { v, end, kind: c.int ? 'int' : 'dec', digits: c.digits };
}

// ─── Units ───────────────────────────────────────────────────────────────────

function unitAt(T, i, afterQty) {
  const t = T[i];
  if (!t || t.type !== 'word' || t.lock) return null;
  let end = i + 1;
  const skipDot = () => { if (T[end]?.w === '.' && T[end].s === T[end - 1].e) end++; };
  if (t.raw.length === 1) {
    if (!afterQty) return null;
    const e = U.lookup[t.raw] ?? (/[tTcClL]/.test(t.raw) ? null : U.lookup[t.w]);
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
  let e = U.lookup[w] ?? U.lookup[t.raw] ?? (w.endsWith('s') ? U.lookup[w.slice(0, -1)] : null);
  if (!e && EXTRA_UNITS[w]) e = canonicalUnit(EXTRA_UNITS[w]);
  if (e) { skipDot(); return { entry: e, end }; }
  if (UNKNOWN_UNITS.has(w)) return afterQty ? { unknown: true, end } : null;
  // Misspelt unit directly after a number: "2 tablspoons", "1 cuo", "3 cps"
  if (afterQty && w.length >= 2 && !IDX.vocab.has(w) && !COMMON.has(w) && !DESCRIPTORS.has(w) && !(w in ONES) && !(w in DENOM)) {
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
      else if (d === bestD && best && U.lookup[cand].canonical !== U.lookup[best].canonical) tie = true;
    }
    if (best && !tie) { skipDot(); return { entry: U.lookup[best], end, typo: true }; }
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
  const q = parseQuantity(T, i);
  if (q) {
    // "half a cup", "three quarters of a cup", "2/3 of a cup", "half of one cup"
    if (q.v < 1) {
      let j = q.end; if (W(T, j) === 'of') j++;
      if (j > q.end) {                                   // "half of cup", "two thirds of tablespoon"
        const u = unitAt(T, skipMods(T, j), true);
        if (u && !u.unknown) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits });
      }
      if (W(T, j) === 'a' || W(T, j) === 'an' || W(T, j) === 'one') {
        const k = skipMods(T, j + 1);
        const u = unitAt(T, k, true);
        if (u && !u.unknown) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits });
        if (u && u.unknown) return { start, end: u.end, qty: q.v, unknownUnit: true, unitWord: T[u.end - 1].w };
      }
    }
    const k = skipMods(T, q.end);
    const u = unitAt(T, k, true);
    if (u && u.unknown) return { start, end: u.end, qty: q.v, unknownUnit: true, unitWord: T[u.end - 1].w };
    if (u) return finish(T, { start, qty: q.v, u, end: u.end, additive, spoken: !q.digits });
    return null;
  }
  // Speech-recognition homophones, only when a unit follows: "too cups", "for tablespoons", "have a cup"
  const hw = W(T, i);
  if (hw && hw in HOMOPHONE_NUM) {
    const k = skipMods(T, i + 1);
    const u = unitAt(T, k, false);
    // "… to grams", "cups to ounces please" name the target of a conversion, not an amount
    const convertTarget = hw === 'to' && u && (u.end >= T.length || T[u.end].type === 'punct' || (FUNCTION_WORDS.has(T[u.end].w) && T[u.end].w !== 'of'));
    if (u && !u.unknown && !convertTarget) return finish(T, { start, qty: HOMOPHONE_NUM[hw], u, end: u.end, additive, spoken: true, homophone: true });
  }
  if (hw === 'have' && (W(T, i + 1) === 'a' || W(T, i + 1) === 'an') && !/^(i|we|you|they|ive|weve|to|ill)$/.test(W(T, i - 1) ?? '')) {
    const k = skipMods(T, i + 2);
    const u = unitAt(T, k, false);
    if (u && !u.unknown) return finish(T, { start, qty: 0.5, u, end: u.end, additive, spoken: true, homophone: true });
  }
  // "a cup", "a heaping tablespoon", "an ounce"
  if (W(T, i) === 'a' || W(T, i) === 'an') {
    const k = skipMods(T, i + 1);
    const u = unitAt(T, k, false) ?? (UNKNOWN_UNITS.has(W(T, k)) ? { unknown: true, end: k + 1 } : null);
    if (u && !u.unknown) return finish(T, { start, qty: 1, u, end: u.end, additive, spoken: true });
    if (u && u.unknown) return { start, end: u.end, qty: 1, unknownUnit: true, unitWord: T[u.end - 1].w };
  }
  return null;
}

function finish(T, m) {
  const out = { start: m.start, end: m.end, qty: m.qty, unit: m.u.entry, additive: m.additive, typoUnit: !!m.u.typo, spoken: !!m.spoken, homophone: !!m.homophone };
  const fr = trailingFraction(T, out.end);
  if (fr) { out.qty += fr.v; out.end = fr.end; out.compound = true; }
  // "one cup more", "half a cup extra"
  if (W(T, out.end) === 'more' || W(T, out.end) === 'extra') { out.additive = true; out.end++; }
  return out;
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
        const b = { start: i, end: u.end, qty: null, unit: u.entry, bareUnit: true };
        const fr = trailingFraction(T, b.end);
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
    if (q && !pronounOne && !pointed && !(q.kind === 'frac' && !T[i].frac && q.end === i + 1 && T[i].w !== 'half')) {
      out.push({ start: i, end: q.end, qty: q.v, unit: null, bareQty: true, spoken: !q.digits });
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
  if (words.length > 1 && !BAG_STOP.has(words[0]) && !BAG_STOP.has(words[words.length - 1])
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

const MAXN = 10;

function findMentions(T, free, inMeasure) {
  const mentions = [];
  const n = T.length;
  const wordOk = i => free[i] && T[i].type === 'word';
  for (let i = 0; i < n;) {
    if (!(free[i] && (T[i].type === 'word' || (T[i].type === 'num' && T[i].lock)))) { i++; continue; }
    let best = null;
    const consider = (end, hit, len, typos, wordsUsed) => {
      const cand = { start: i, end, name: hit.name, tier: typos ? 'typo' : hit.tier, typos: typos ?? 0, len, words: wordsUsed };
      if (!best || cand.len > best.len || (cand.len === best.len && TIER[cand.tier] < TIER[best.tier])) best = cand;
    };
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
          if (!IDX.solid.has(w) && !COMMON.has(w) && !DESCRIPTORS.has(w)) { const c = typoCandidates(w); if (c.length) { unknown++; alts.push(...c); } }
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
          const attached = (i > 0 && (inMeasure[i - 1] || (T[i - 1].w === 'of' && i > 1 && inMeasure[i - 2]))) || inMeasure[idxs[len - 1] + 1];
          if (!attached || ambiguous || len > 1) continue;
        }
        consider(idxs[len - 1] + 1, found.hit, len, found.typos, found.acc);
        best.allTypo = found.typos === len; best.ambiguous = ambiguous;
        break;
      }
    }
    if (best) { mentions.push(best); i = best.end; } else i++;
  }
  return mentions;
}

// ─── Main ────────────────────────────────────────────────────────────────────

export function extract(input) {
  const tk = tokenize(input);
  const s = tk.s;
  let T = dropFillers(tk.T);
  fixNumberTypos(T);
  const n = T.length;
  const signals = [];

  // Ingredient names that contain number or unit words ("half and half", "00 flour", "six grain blend")
  // are protected before any quantity parsing.
  for (let i = 0; i < n; i++) {
    for (let len = Math.min(6, n - i); len >= 1; len--) {
      const win = T.slice(i, i + len);
      if (win.some(t => t.type === 'punct' || t.lock)) continue;
      const k = win.map(t => t.w).join(' ');
      if (!IDX.numberish.has(k)) continue;
      // a leading number directly followed by a real unit is a measure, not a name
      if (len === 1 && !(i > 0 && (T[i - 1].w === 'of' || T[i - 1].w === 'the' || unitAt(T, i - 1, true)))) continue;
      for (const t of win) t.lock = true;
      break;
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

  const mentions = findMentions(T, free, inMeasure);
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
        const ws = [...leftWords, ...extra];
        const name = IDX.bagSet.get(setKey(ws)) ?? IDX.bag.get(bagKey(ws));
        if (!name) continue;
        const merged = { start: leftStart, end, name, tier: left?.tier === 'typo' ? 'typo' : 'bag', typos: left?.typos ?? 0, len: ws.length, words: ws };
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
    if (T[j].w === 'of' && T[j - 1]?.w === 'instead') return true;
    if (T[j].w === 'as' && /^(misread|misheard|mistook|read|heard|saw)$/.test(T[j - 2]?.w ?? '')) return true;
    // "sorry, i said three" / "i thought one but it says two": a report of the mistake, not the new value
    if (/^(said|read|wrote|thought|typed)$/.test(T[j].w) && T.some(t => t.mark) && (j === 0 || /^(i|ive|id)$/.test(T[j - 1].w) || T[j - 1].mark || T[j - 1].type === 'punct')) return true;
    return false;
  };

  // ── Measures: merge sums, then let later values replace earlier ones ──
  const groups = [];
  for (const m of measuresRaw) {
    m.negated = isNegated(m.start);
    let prev = groups[groups.length - 1];
    // "a quarter plus a quarter tablespoon"
    if (prev && prev.bareQty && !prev.negated && !m.negated && m.unit && m.qty != null && !m.unknownUnit) {
      const bw = T.slice(prev.end, m.start).map(t => t.w);
      if (bw.length === 1 && (bw[0] === 'plus' || bw[0] === '+' || (bw[0] === 'and' && prev.qty < 1 && m.qty < 1))) {
        m.qty += prev.qty; m.start = prev.start; m.sum = true; groups.pop(); prev = groups[groups.length - 1];
      }
    }
    if (prev && !m.negated && !prev.negated && m.unit && prev.unit && m.qty != null && prev.qty != null && !m.unknownUnit && !prev.unknownUnit
        && sameDimension(m.unit, prev.unit) && !markerBetween(prev.end, m.start)) {
      const between = T.slice(prev.end, m.start).filter(t => t.w !== ',');
      const bw = between.map(t => t.w);
      const last = bw[bw.length - 1];
      const adjacent = m.start === prev.end;
      const plus = last === 'plus' || last === '+' || (between.length > 0 && between.length <= 3 && bw.every(w => CONNECTORS.has(w)) && bw.some(w => w === 'and' || w === 'plus'));
      const andAfterIngredient = last === 'and' && between.length > 1 && between.slice(0, -1).every((t, k) => inMention[prev.end + k] || t.w === 'of' || t.w === 'the');
      const smaller = unitSize(m.unit) < unitSize(prev.unit);
      // "a cup minus two tablespoons", "1 cup less 2 tbsp"
      if (between.length === 1 && (last === 'minus' || last === 'less') && m.qty * unitSize(m.unit) < prev.qty * unitSize(prev.unit)) {
        prev.qty -= m.qty * unitSize(m.unit) / unitSize(prev.unit);
        prev.end = m.end; prev.sum = true; prev.typoUnit = prev.typoUnit || m.typoUnit;
        continue;
      }
      const mentionAfter = mentions.some(x => x.start >= m.end && x.start <= m.end + 2);
      if ((adjacent && smaller) || plus || m.additive || (andAfterIngredient && !mentionAfter)) {
        prev.qty += m.qty * unitSize(m.unit) / unitSize(prev.unit);
        prev.end = m.end; prev.sum = true; prev.typoUnit = prev.typoUnit || m.typoUnit;
        continue;
      }
    }
    groups.push({ ...m });
  }

  const state = { qty: null, unit: null, group: null, implicitOne: false, corrected: false, unknownUnit: false, typoUnit: false };
  let lastEnd = 0; let seenFull = false;
  const anyFull = groups.some(g => g.unit && g.qty != null && !g.negated);
  for (const g of groups) {
    if (g.negated) { lastEnd = g.end; continue; }
    // "100 grams (about 3/4 cup)", "1 stick or 1/2 cup": a restatement in other units, not a new amount
    if (seenFull && g.unit && g.qty != null && (T[g.start - 1]?.w === '(' || T[g.start - 1]?.w === 'or')) { lastEnd = g.end; continue; }
    const after = markerBetween(lastEnd, g.start) || (groups.some(x => x.negated && x.end <= g.start && x.end >= lastEnd));
    if (g.unknownUnit) {
      if (!seenFull) { state.qty = g.qty; state.unit = null; state.unknownUnit = true; state.unitWord = g.unitWord; state.group = g; }
    } else if (g.unit && g.qty != null) {
      if (state.group && (seenFull || after) && (state.qty !== g.qty || state.unit !== g.unit)) state.corrected = true;
      state.qty = g.qty; state.unit = g.unit; state.group = g; state.implicitOne = false; state.unknownUnit = false;
      state.typoUnit = !!g.typoUnit; seenFull = true;
    } else if (g.bareUnit) {
      if (seenFull && after) {
        if (state.unit !== g.unit) { state.unit = g.unit; state.corrected = true; state.unknownUnit = false; }
      } else if (!anyFull && state.unit == null) {
        // "cup of flour": an implied "one"; only trusted at the start or before "of"
        const lead = g.start === 0 || T[g.end]?.w === 'of' || T.slice(0, g.start).every(t => UNIT_MODS.has(t.w));
        if (lead) { state.unit = g.unit; if (state.qty == null) { state.qty = 1; state.implicitOne = true; } state.group = g; seenFull = true; }
      }
    } else if (g.bareQty) {
      const next = T[g.end];
      const nextOk = !next || next.type === 'punct' || next.mark || FUNCTION_WORDS.has(next.w) || inMention[g.end];
      if (seenFull && after && nextOk && !(state.unit == null)) {
        if (state.qty !== g.qty) { state.qty = g.qty; state.corrected = true; state.implicitOne = false; }
      } else if (!anyFull && !seenFull) {
        // A count ("three eggs") or a draft number that a later full measure replaces.
        const m = inMention[g.end] ?? inMention[skipMods(T, g.end)];
        if (m || state.qty == null || after) {
          if (state.qty != null && after) state.corrected = true;
          state.qty = g.qty; state.unit = null; state.group = g;
        }
      } else if (!seenFull) {
        state.qty = g.qty; state.group = g;
      }
    }
    lastEnd = g.end;
  }
  if (groups.some(g => g.sum && g === state.group)) signals.push('compound-quantity');
  if (state.corrected) signals.push('correction');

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
  // "not now honey", "put that down sweetie": a term of address at the end of a clause, not an ingredient
  for (const m of mentions) {
    if (m.end - m.start !== 1 || !ENDEARMENTS.has(T[m.start].w)) continue;
    const pv = T[m.start - 1]; const nx = T[m.end];
    if (pv && pv.type === 'word' && !pv.mark && !inMeasure[m.start - 1] && !inMention[m.start - 1] && !SKIP_AFTER.has(pv.w) && !DESCRIPTORS.has(pv.w)
        && (!nx || nx.type === 'punct' || FUNCTION_WORDS.has(nx.w))) { m.negated = true; m.vocative = true; }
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
      afterMeasure: prevM.afterMeasure, beforeMeasure: prevM.beforeMeasure, prep: false, repairOf: prevM.name };
    mentions.push(rep); mentions.sort((x, y) => x.start - y.start);
    for (let i = a; i < b; i++) inMention[i] = rep;
  }

  const live = mentions.filter(m => !m.negated && !m.nonHead);
  const wordSet = m => new Set((m.words ?? []).filter(w => !BAG_STOP.has(w)).map(stem));
  const isSubset = (a, b) => { const A = wordSet(a); const B = wordSet(b); return A.size < B.size && [...A].every(w => B.has(w)); };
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
    if (!cand || cand.prep) continue;
    let extra = 0;
    for (let i = at + 1; i < cand.start; i++) {
      if (inMeasure[i] || T[i].type === 'punct' || FUNCTION_WORDS.has(T[i].w) || DESCRIPTORS.has(T[i].w)) continue;
      extra++;
    }
    if (extra > 2) continue;
    // a typo-only guess after a marker is not enough to override an earlier exact mention
    if (cand.tier === 'typo' && cand.allTypo && !cand.afterMeasure && !cand.beforeMeasure && live.some(m => m.start < at)) continue;
    chosen = cand; byMarker = true; viaCorrection = live.some(m => m.start < at && m.name !== cand.name);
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
  if (viaCorrection) signals.push('correction');

  // An unknown noun phrase sitting right after the amount ("350 grams of sunshine for my lemon cake")
  // is what is being measured; a known ingredient elsewhere in the sentence does not override it.
  let orphan = [];
  const orphanSpan = (() => {
    const g = state.group ?? fullMeasures[fullMeasures.length - 1];
    if (!g) return null;
    let a = g.end; while (a < n && (SKIP_AFTER.has(T[a].w) || DESCRIPTORS.has(T[a].w))) a++;
    if (a >= n || inMention[a] || T[a].type !== 'word' || T[a].mark || inMeasure[a]) return null;
    if (FUNCTION_WORDS.has(T[a].w) || NOISE_WORDS.has(T[a].w) || UNIT_MODS.has(T[a].w)) return null;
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
    for (const m of live) {
      if (m === chosen || m.name === chosen.name || m.prep) continue;
      if (byMarker && m.start < chosen.start) continue;
      if (isSubset(m, chosen) || isSubset(chosen, m)) continue;
      if (sc(m) >= sc(chosen) && sc(m) > 0) rivals++;
    }
  }

  // ── Evidence around the chosen mention ──
  const isBoundary = i => i < 0 || i >= n || T[i].type === 'punct' || T[i].mark || inMeasure[i] || FUNCTION_WORDS.has(T[i].w) || T[i].w === 'one'
    || (NOISE_WORDS.has(T[i].w) && !IDX.vocab.has(T[i].w));
  let phrase = ''; let before = []; let after = []; let npStart = -1; let npEnd = -1; let glued = false;
  const typedShape = fullMeasures.length === 1 && fullMeasures[0].start === 0 && !T.some(t => t.mark) && !groups.some(g => g.negated);

  if (chosen) {
    let a = chosen.start; while (!isBoundary(a - 1) && !inMention[a - 1]) a--;
    let b = chosen.end; while (!isBoundary(b) && !inMention[b]) b++;
    // Adverbs in front ("finely", "freshly") and participles/adverbs behind ("softened", "dissolved", "gently")
    // describe preparation; they do not change which ingredient is meant.
    before = T.slice(a, chosen.start).map(t => t.w).filter((w, k) => !DESCRIPTORS.has(w) && !/..ly$/.test(w)
      && !(UNKNOWN_UNITS.has(w) && inMeasure[a + k - 1]));          // "8 oz package cream cheese"
    after = T.slice(chosen.end, b).map(t => t.w).filter(w => !DESCRIPTORS.has(w) && !/..(ed|ly)$/.test(w));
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

  if (groups.some(g => g === state.group && g.spoken)) signals.push('spoken-number');
  if (chosen && (chosen.beforeMeasure && !chosen.afterMeasure)) signals.push('reorder');
  if (chosen && chosen.tier === 'typo') signals.push('typo');
  if (chosen && chosen.tier === 'repair') signals.push('correction');
  if (state.typoUnit) signals.push('typo-unit');

  return {
    quantity: state.qty,
    unit: state.unit,                      // units.json lookup entry or null
    unknownUnit: state.unknownUnit,
    unknownUnitWord: state.unknownUnit ? state.unitWord ?? null : null,
    implicitOne: state.implicitOne,
    typoUnit: state.typoUnit,
    homophone: !!state.group?.homophone,
    correctedMeasure: state.corrected,
    measureCount: fullMeasures.length,
    articleCount: !!chosen && state.qty == null && !fullMeasures.length && (chosen.words?.[0] === 'an' || chosen.words?.[0] === 'a' || /^(a|an)$/.test(T[chosen.start - 1]?.w ?? '')),
    mention: chosen,                       // { name, tier, typos, afterMeasure, beforeMeasure, prep } or null
    mentionText: chosen ? (chosen.tier === 'repair' ? chosen.words.join(' ') : s.slice(T[chosen.start].s, T[chosen.end - 1].e).toLowerCase()) : '',
    viaCorrection,
    rivals,
    before, after, glued, orphan,          // unexplained words around the mention / after the amount
    phrase,                                // noun phrase around the mention (or best guess when there is none)
    typedShape, typedPhrase,
    hasMarker: T.some(t => t.mark),
    tokens: n,
    signals: [...new Set(signals)],
  };
}
