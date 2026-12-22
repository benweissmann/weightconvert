// "Did you mean": decides when a line deserves a second look and what to offer.
//
//   { kind: 'ingredient' | 'amount' | 'correction', phrase, options: [{ ingredient, quantity, unit, grams, label, also }] }
//
// 'ingredient'  the food word covers several rows of clearly different weight ("coconut", "kosher salt").
//               These come from data/ambiguous.json, never from the model: it was trained on house defaults, so
//               it is certain about "nuts" and its probabilities say nothing about ambiguity.
// 'amount'      the numbers can be read in more than one way ("2 8 oz", "11/2 cups", "2 or 3 cups", "2 spoons").
// 'correction'  the words are not a food we know, and one entry is very likely what was meant ("semi leena").
//               Spelling, sound and the model's opinion are weighed together (weights: suggest-model.json).
//
// Options are most likely first; the UI shows options[0] as its answer. Options that weigh the same are one option
// (`also` holds the other names), and when everything weighs the same there is no question left: `settled` then
// carries the answer, e.g. "8 oz chocolate".
import ambiguous from '../data/ambiguous.json' with { type: 'json' }
import weights from './suggest-model.json' with { type: 'json' }
import { DESCRIPTORS } from './extract.js'
import { gramsFor } from './router.js'

const SAME = 0.05            // weights this close are the same option
const DIFFERENT = 0.1        // a question is worth asking only when the options differ by more than this
const MAX_OPTIONS = 4
const SURE = 0.9            // the model's probability for its ingredient
const MAX_GRAMS = 20000     // a correction to more than this rests on a misread amount

const NOISE = new Set(('a an the of some about around roughly like maybe please thanks um uh er hmm so just say worth that this ' +
  'my your i need want got have with for in into stuff kind sort type any other plain regular').split(' '))
const wordsOf = s => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[®™]/g, '')
  .split(/[^a-z0-9'&-]+/).filter(Boolean)
const singular = w => w.length <= 3 ? w : w.endsWith('ies') ? w.slice(0, -3) + 'y'
  : /(ch|sh|x|ato|ss)es$/.test(w) ? w.slice(0, -2) : /[^s]s$/.test(w) ? w.slice(0, -1) : w
const keyOf = s => wordsOf(s).map(singular).join(' ')

const byTerm = new Map()
for (const row of ambiguous) for (const t of row.terms) byTerm.set(t.startsWith('=') ? t : keyOf(t), row)

const differ = (a, b) => Math.abs(a - b) / Math.max(a, b)

// ─── Same weight, one option ─────────────────────────────────────────────────
export function mergeSame(options) {
  const out = []
  for (const o of options) {
    if (!Number.isFinite(o.grams) || !(o.grams > 0)) continue
    const same = out.find(x => differ(x.grams, o.grams) <= SAME)
    if (!same) out.push({ ...o, also: [] })
    else if (same.ingredient !== o.ingredient) same.also.push({ ingredient: o.ingredient, label: o.label })
  }
  return out.slice(0, MAX_OPTIONS)
}
const worthAsking = options => options.length > 1
  && differ(Math.min(...options.map(o => o.grams)), Math.max(...options.map(o => o.grams))) > DIFFERENT

// ─── Ambiguous foods ─────────────────────────────────────────────────────────
// The table row for a phrase, given every state word said on the line. A state word that some options have in
// their name narrows the choice ("sliced garlic"); one that none has names another food, and nothing is offered.
export function ambiguousFor(phrase, text = phrase) {
  const words = wordsOf(phrase).filter(w => !NOISE.has(w))
  const exact = byTerm.get('=' + words.join(' ')) ?? byTerm.get(words.map(singular).join(' '))
  const rest = words.filter(w => !DESCRIPTORS.has(w))
  const row = exact ?? byTerm.get(rest.map(singular).join(' '))
  const covered = new Set(exact ? words : rest)
  const states = [...new Set([...words, ...wordsOf(text)])].filter(w => DESCRIPTORS.has(w) && !covered.has(w))
  // the full phrase with its state word may have a row of its own ("fresh berries")
  if (states.length === 1) {
    const own = byTerm.get(keyOf(`${states[0]} ${words.join(' ')}`))
    if (own) return own.options
  }
  if (!row) return null
  const left = states.length ? row.options.filter(o => states.every(s => wordsOf(o.ingredient).includes(s))) : row.options
  // the line may name the kind elsewhere ("dry milk powder, instant")
  const said = new Set(wordsOf(text).filter(w => !words.includes(w)).map(singular))
  const named = left.map(o => new Set(wordsOf(`${o.label} ${o.ingredient}`).map(singular)))
  const telling = [...said].filter(w => !NOISE.has(w) && named.some(n => n.has(w)) && !named.every(n => n.has(w)))
  const hits = telling.length ? left.filter((o, i) => telling.every(w => named[i].has(w))) : left
  return hits.length ? hits : left.length ? left : null
}

// ─── Ambiguous amounts ───────────────────────────────────────────────────────
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, fourteen: 14, fifteen: 15, sixteen: 16, half: '1/2', third: '1/3', thirds: '1/3', quarter: '1/4', quarters: '1/4' }
const UNICODE = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }
const NUM = String.raw`(?:\d+[ -]\d+/\d+|\d+/\d+|\d*\.\d+|\d+)`
const FRACTION_TAIL = String.raw`(?:1/2|1/3|2/3|1/4|3/4|1/8|3/8|5/8|7/8)`
const value = s => {
  const m = /^(?:(\d+)[ -])?(\d+)\/(\d+)$/.exec(s)
  return m ? Number(m[1] ?? 0) + m[2] / m[3] : Number(s)
}
function digits(text) {
  return String(text).toLowerCase()
    .replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (c, i, s) => (/\d/.test(s[i - 1] ?? '') ? ' ' : '') + UNICODE[c])
    .replace(/\bthree[ -]quarters?\b/g, '3/4').replace(/\btwo[ -]thirds?\b/g, '2/3')
    .replace(/\b(\w+) and an? (half|quarter|third)\b/g, (m, a, f) => (a in NUMBER_WORDS || /^\d+$/.test(a)) ? `${NUMBER_WORDS[a] ?? a} ${NUMBER_WORDS[f]}` : m)
    .replace(/[a-z]+/g, w => NUMBER_WORDS[w] ?? w)
    .replace(/\s+/g, ' ')
}
const COMMON = [[1 / 8, '⅛'], [1 / 4, '¼'], [1 / 3, '⅓'], [3 / 8, '⅜'], [1 / 2, '½'], [2 / 3, '⅔'], [5 / 8, '⅝'], [3 / 4, '¾'], [7 / 8, '⅞']]
export function niceNumber(x) {
  const whole = Math.floor(x + 0.005), rest = x - whole
  if (rest < 0.005) return String(whole)
  const f = COMMON.find(([v]) => Math.abs(v - rest) < 0.006)
  return f ? (whole || '') + f[1] : String(Math.round(x * 100) / 100)
}
const SHORT = { tablespoon: 'tbsp', teaspoon: 'tsp', ounce: 'oz', pound: 'lb', gram: 'g', kilogram: 'kg', milliliter: 'ml', fluid_ounce: 'fl oz' }
const unitWord = (u, q) => u == null ? '' : SHORT[u] ?? (q > 1 ? u + 's' : u)
export const amountLabel = (q, u) => `${niceNumber(q)} ${unitWord(u, q)}`.trim()

// Possible readings [{ quantity, unit, label }] of the amount, most likely first, or null when there is only one.
export function amountReadings(text, units) {
  const t = digits(text)
  const unitAt = s => {
    const m = /^\s*-?\s*(fl(?:uid)?\.? ?oz\.?|fluid ounces?|[a-z]+)\b/.exec(s)
    const u = m && (units.lookup[m[1]] ?? units.lookup[m[1].replace(/\.$/, '')] ?? units.lookup[m[1].replace(/s$/, '')])
    return u ? { ...u, word: m[1] } : null
  }
  const read = (list, unit) => {
    const out = []
    for (const [quantity, label] of list) {
      if (quantity > 0 && !out.some(o => Math.abs(o.quantity - quantity) < 0.01)) out.push({ quantity, unit, label: label ?? amountLabel(quantity, unit) })
    }
    return out.length ? out : null
  }
  let m

  // "2 or 3 cups", "1-2 tbsp": the app answers with the middle; both ends are offered
  m = new RegExp(`(?<![\\d./])(${NUM}) ?(?:-|–|—|to|or) ?(${NUM})(?![\\d/])(.*)`).exec(t)
  if (m) {
    const [a, b] = [value(m[1]), value(m[2])], u = unitAt(m[3])
    // "1-1/2 cups" is one and a half
    const mixed = /^\d+$/.test(m[1]) && b < 1
    if (!mixed && a < b && b <= 4 * a && (u || !/^\s*[a-z]*\s*\d/.test(m[3]))) {
      const mid = (a + b) / 2, c = u?.canonical ?? null
      return read([[mid, `${niceNumber(a)}–${niceNumber(b)} ${unitWord(c, b)}`.trim()], [a], [b]], c)
    }
  }

  // "11/2 cups": 1 1/2 with the space lost (nobody writes eleven halves)
  m = new RegExp(`(?<![\\d./] ?)(\\d)(${FRACTION_TAIL})(?![\\d/])(.*)`).exec(t)
  if (m) {
    const u = unitAt(m[3])
    if (u) return read([[Number(m[1]) + value(m[2])], [value(m[1] + m[2]), `${m[1]}${m[2]} ${unitWord(u.canonical, 2)}`]], u.canonical)
  }

  // "13 cup": a lost slash, given away by the singular unit
  m = /(?<![\d./] ?)(1)(2|3|4|8)(?![\d./])(.*)|(?<![\d./] ?)(23|34)(?![\d./])(.*)/.exec(t)
  if (m) {
    const [n, d, rest] = m[1] ? [m[1], m[2], m[3]] : [m[4][0], m[4][1], m[5]]
    const u = unitAt(rest)
    if (u && ['cup', 'teaspoon', 'tablespoon'].includes(u.canonical) && /^(cup|teaspoon|tablespoon)$/.test(u.word)) return read([[n / d], [Number(n + d)]], u.canonical)
  }

  // "1 1 2 cups": 1 1/2 dictated number by number
  m = /(?<![\d./] ?)(\d) ([1-3]) ([2348]) ?(?![\d./])(.*)/.exec(t)
  if (m && Number(m[2]) < Number(m[3])) {
    const u = unitAt(m[4])
    if (u) return read([[Number(m[1]) + m[2] / m[3]]], u.canonical)
  }

  // two numbers side by side
  m = new RegExp(`(?<![\\d./] ?)(\\d+) (${NUM})(?![\\d/])(.*)`).exec(t)
  if (m && /^\d+\/\d+$/.test(m[2])) {
    // "2 half cups" (the words were not "two and a half"): two halves, or two and a half
    if (/\b(?:\d+|one|two|three|four|five|six)\s+(?:half|quarter|third|two[ -]thirds?|three[ -]quarters?)\b/i.test(text)) {
      const u = unitAt(m[3]), a = Number(m[1]), f = value(m[2])
      if (u && a > 1) return read([[a * f, `${a} × ${amountLabel(f, u.canonical)}`], [a + f]], u.canonical)
    }
    return null
  }
  if (m) {
    const a = Number(m[1]), b = value(m[2]), u = unitAt(m[3])
    if (!u) return null
    const c = u.canonical, whole = Number.isInteger(b)
    const container = /\b(can|tin|bag|box|package|pkg|packet|pack|jar|bottle|block|brick|tub|carton|bar)s?\b/.test(t)
    if (u.massG || c === 'fluid_ounce' || c === 'milliliter') {
      if (container || a === 1) return null            // "one 14 oz can", "two 8 oz packages": the parser reads these
      if (b >= 3 && a <= 12 && b > a) return read([[a * b, `${a} × ${amountLabel(b, c)}`], [b]], c)
    }
    const range = b > a && b - a <= 1
    const fraction = whole && a < b && [2, 3, 4, 8].includes(b)
    // a half teaspoon is common, two thirds of a tablespoon is not
    const fracOk = fraction && (c !== 'tablespoon' || b === 2)
    const list = []
    if (fracOk) list.push([a / b])
    if (range) list.push([a], [b])
    else if (!fracOk) list.push([b], [a])
    return read(list, c)
  }

  // "2 spoons of honey"
  m = new RegExp(`(?<![\\d./])(${NUM})\\s+(?:big |small |heaped |heaping |level )?(?:spoons?|spoonfuls?|spoonsful)\\b`).exec(t)
  if (m) return ['tablespoon', 'teaspoon'].map(unit => ({ quantity: value(m[1]), unit, label: amountLabel(value(m[1]), unit) }))
  return null
}

// ─── Corrections ─────────────────────────────────────────────────────────────
// Damerau-Levenshtein distance (a swap of neighbours is one slip).
function distance(a, b) {
  const prev2 = new Array(b.length + 1), prev = Array.from({ length: b.length + 1 }, (_, j) => j), cur = new Array(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1)
    }
    for (let j = 0; j <= b.length; j++) { prev2[j] = prev[j]; prev[j] = cur[j] }
  }
  return prev[b.length]
}
const similar = (a, b) => a && b ? 1 - distance(a, b) / Math.max(a.length, b.length) : 0
// How a word sounds, roughly: spellings that English says alike come out alike.
export const sound = s => s.replace(/[^a-z]/g, '')
  .replace(/^kn/, 'n').replace(/^wr/, 'r').replace(/^wh/, 'w').replace(/ph/g, 'f').replace(/tch|sch|sh|ch/g, 'x').replace(/ck/g, 'k')
  .replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/dg(?=e)/g, 'j').replace(/z/g, 's').replace(/gh/g, '').replace(/v/g, 'f')
  .replace(/d/g, 't').replace(/b/g, 'p').replace(/g/g, 'k').replace(/h/g, '').replace(/y/g, 'i').replace(/w/g, 'u')
  .replace(/[aeiou]+/g, 'a').replace(/(.)\1+/g, '$1')
const letters = s => [...s].sort().join('')
function sharedLetters(a, b) {
  let i = 0, j = 0, n = 0
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { n++; i++; j++ } else if (a[i] < b[j]) i++; else j++ }
  return a.length + b.length ? 2 * n / (a.length + b.length) : 0
}
const formOf = s => {
  const words = wordsOf(s).map(w => w.replace(/[^a-z]/g, '')).filter(Boolean), flat = words.join('')
  return { flat, words, sounds: words.map(sound), sound: sound(flat), letters: letters(flat) }
}
// The least well matched word: "tamarind paste" is not "tahini paste", however alike the whole looks. Only when
// both have the same number of words; otherwise words were split or joined ("rue barb") and the sound of the
// whole has to do.
function worstWord(a, b, heard) {
  if (a.words.length !== b.words.length) return heard
  return Math.min(...a.words.map((w, i) => Math.max(similar(w, b.words[i]), similar(a.sounds[i], b.sounds[i]), sharedLetters(letters(w), letters(b.words[i])) - 0.1)))
}

// Every way of writing an entry: its name (without the bracket, too) and its aliases.
export function spellingIndex(ingredients, aliases) {
  const out = [], seen = new Set()
  const add = (text, ingredient) => {
    const f = formOf(text)
    if (f.flat.length < 3 || seen.has(f.flat)) return
    seen.add(f.flat); out.push({ text, ingredient, ...f })
  }
  for (const [a, name] of Object.entries(aliases)) add(a, name)
  for (const i of ingredients) { add(i.name.split(/[(;,]/)[0], i.name); add(i.name, i.name) }
  // Some aliases are common misspellings themselves ("olive oile"). A correction is shown in proper words: ones
  // that occur in a database name or in several aliases; failing that, the name itself.
  const uses = new Map()
  for (const a of Object.keys(aliases)) for (const w of new Set(wordsOf(a))) uses.set(w, (uses.get(w) ?? 0) + 1)
  for (const i of ingredients) for (const w of wordsOf(i.name)) uses.set(w, 99)
  out.clean = ({ text, ingredient }) => wordsOf(text).every(w => uses.get(w) >= 4 || uses.get(singular(w)) >= 4) ? text.split(/ ?\(/)[0].toLowerCase() : ingredient.split(/ ?[(;,]/)[0].toLowerCase()
  return out
}

// The words of the line that are not its amount: "a cup of dry keen wah, please" → "dry keen wah".
const CONTAINERS = new Set('can tin bag box package pkg packet pack jar bottle block brick tub carton bar container stick'.split(' '))
export function foodWords(text, units) {
  const t = digits(text).replace(/\([^)]*\d[^)]*\)/g, ' ').replace(/\d+(?:[./]\d+)?/g, m => ` ${m} `)
  const out = wordsOf(t).filter(w => /[a-z]/.test(w) && !NOISE.has(w))
  // units and containers are dropped up to the first food word, and never when nothing else would be left
  const isUnit = w => units.lookup[w] || units.lookup[w.replace(/s$/, '')] || CONTAINERS.has(w.replace(/s$/, ''))
  const amounts = out.filter(isUnit)
  const left = out.filter(w => !isUnit(w) || amounts.indexOf(w) > 1)
  return left.join(' ')
}

// The best entry for a misheard or misspelt phrase, with the evidence for it.
export function bestCorrection(phrase, enc, index) {
  // whole phrase, and without noise and state words ("dry keen wah", "roobarb cut up in slices")
  const words = wordsOf(phrase)
  const forms = [words, words.filter(w => !NOISE.has(w)), words.filter(w => !NOISE.has(w) && !DESCRIPTORS.has(w))]
    .map(ws => formOf(ws.join(' '))).filter((f, i, all) => f.flat.length >= 3 && all.findIndex(x => x.flat === f.flat) === i)
  if (!forms.length) return null
  const p = new Map((enc?.topIngredients ?? []).map(x => [x.label, x.p]))
  const best = new Map()
  for (const e of index) for (const f of forms) {
    if (Math.abs(e.flat.length - f.flat.length) > Math.max(4, 0.4 * f.flat.length)) continue
    const shared = sharedLetters(e.letters, f.letters)
    if (shared < 0.55) continue
    const spelling = similar(f.flat, e.flat), heard = similar(f.sound, e.sound)
    const model = p.get(e.ingredient) ?? 0
    const worst = worstWord(f, e, heard)
    const score = 0.35 * spelling + 0.3 * heard + 0.2 * shared + 0.25 * worst + 0.15 * model
    const old = best.get(e.ingredient)
    if (!old || score > old.score) best.set(e.ingredient, { ingredient: e.ingredient, text: e.text, spelling, heard, shared, worst, model, score, length: f.flat.length, words: f.words.length })
  }
  const ranked = [...best.values()].sort((a, b) => b.score - a.score)
  if (!ranked.length) return null
  const top = ranked[0]
  top.lead = top.score - (ranked[1]?.score ?? 0)
  top.none = enc && !enc.shown ? enc.p[0] : 0          // the model says "not a food I know"
  top.elsewhere = Math.max(0, ...[...p].filter(([k]) => k !== top.ingredient).map(([, v]) => v))
  return top
}
export const CORRECTION_FEATURES = ['spelling', 'heard', 'shared', 'worst', 'model', 'lead', 'none', 'elsewhere', 'long']
export const correctionFeatures = c => [c.spelling, c.heard, c.shared, c.worst, c.model, Math.min(c.lead, 0.3), c.none, c.elsewhere, Math.min(c.length, 14) / 14]
export function correctionProb(c, hasModel = true) {
  const w = hasModel ? weights.withModel : weights.alone
  const z = correctionFeatures(c).reduce((s, x, i) => s + x * w.coef[i], w.intercept)
  return 1 / (1 + Math.exp(-z))
}

export const likely = (c, hasModel) => correctionProb(c, hasModel) >= (hasModel ? weights.withModel : weights.alone).threshold

// A slip changes letters; when much more than that differs, the line said something the corrected word does not
// ("part skim ricotta" is not "cheese").
const sameWords = (a, b) => { const x = formOf(a), y = formOf(b); return Math.max(similar(x.flat, y.flat), similar(x.sound, y.sound), sharedLetters(x.letters, y.letters) - 0.1) >= 0.7 }

// ─── Putting it together ─────────────────────────────────────────────────────
// ctx: { ingredients byName Map, units, unitsByCanonical, index (spellingIndex) }
// result: parse(text); shown: the answer about to be shown ({ ingredient, quantity, unit, grams }) or null;
// enc: the model's reading, or null while there is no model.
// Returns { suggest, settled }: at most one of the two is set.
export function suggest(text, result, shown, enc, ctx) {
  const none = { suggest: null, settled: null }
  const phrase = result.debug?.ingredientPhrase ?? ''
  const canonical = u => u == null ? null : ctx.units.lookup[u]?.canonical ?? u
  const grams = (ingredient, q, u) => gramsFor(ctx.byName.get(ingredient), q, u, ctx.unitsByCanonical, text)
  if (result.abstain === 'multiple-ingredients') return none

  // amount
  // (after a spoken correction the numbers on the line are not one amount)
  const readings = result.signals?.corrected ? null : amountReadings(text, ctx.units)
  if (readings) {
    const sureName = /^(literal|m:(exact|stem|bag|squash))/.test(result.signals?.evidence ?? '') && result.abstain !== 'unexplained-modifier'
      && result.abstain !== 'unexplained-head' && result.abstain !== 'compound-ingredient'
    let ingredient = shown?.ingredient ?? (sureName ? result.ingredient : null)
    if (!ingredient) {
      const c = bestCorrection(foodWords(text, ctx.units), enc, ctx.index)
      if (c && likely(c, !!enc)) ingredient = c.ingredient
    }
    if (ingredient) {
      const options = readings.map(r => ({ ingredient, quantity: r.quantity, unit: r.unit, grams: grams(ingredient, r.quantity, r.unit), label: r.label }))
        .filter(o => o.grams != null).map(o => ({ ...o, also: [] }))
      if (options.length > 1 && worthAsking(options)) return { suggest: { kind: 'amount', phrase: phrase || ingredient.toLowerCase(), options }, settled: null }
      if (options.length === 1 && !shown) return { suggest: { kind: 'amount', phrase: phrase || ingredient.toLowerCase(), options }, settled: null }
    }
  }

  const quantity = shown?.quantity ?? (result.abstain === 'ambiguous-amount' ? null : result.quantity) ?? enc?.rawQuantity ?? null
  const unit = shown ? canonical(shown.unit) : result.quantity != null && result.abstain !== 'ambiguous-amount' ? canonical(result.unit) : enc?.rawUnit ?? null
  if (quantity == null || result.abstain === 'unknown-unit' || result.abstain === 'out-of-range') return none

  // food
  const ask = (list, said) => {
    let options = list.map(o => ({ ingredient: o.ingredient, quantity, unit, grams: grams(o.ingredient, quantity, unit), label: o.label }))
    // the house default leads, so that the answer does not change when the question appears
    if (shown) options.sort((a, b) => (b.ingredient === shown.ingredient) - (a.ingredient === shown.ingredient))
    options = mergeSame(options)
    if (!options.length) return null
    if (worthAsking(options)) return { suggest: { kind: 'ingredient', phrase: said, options }, settled: null }
    return shown ? none : { suggest: null, settled: options[0] }
  }
  const food = ambiguousFor(phrase, text)
  if (food) {
    // An answer from outside the options means the line said more than the ambiguous word.
    if (!shown || food.some(o => o.ingredient === shown.ingredient)) return ask(food, phrase) ?? none
    if (/^l:(prefix|contains|fuzzy)/.test(result.signals?.evidence ?? '')) return ask(food, phrase) ?? none
  }

  // spelling
  // An answer that rests on a respelt short word ("cookie batter" as cookie butter) is marked as a correction,
  // unless the model reads the line the same way. Plain typos ("cake flur") would otherwise all be marked.
  // So is an answer that only the model could give, for words the parser does not know ("shugar").
  const fromModel = shown && enc && shown === enc && result.abstain != null && result.abstain !== 'ambiguous-amount'
  const respelt = fromModel || shown && enc && String(result.signals?.evidence ?? '').endsWith(':shortfix') && shown.ingredient === result.ingredient
    && !(enc.ingredient === shown.ingredient && enc.p[0] >= SURE)
  if (shown && !respelt) return ambiguousAfterTypo() ?? none
  const c = bestCorrection(foodWords(text, ctx.units), enc, ctx.index)
  if (!c) return none
  // Spelt as we know it, so there is nothing to correct. The router doubted a line the parser read letter for
  // letter: the parser's reading stands. Otherwise the line says more than the name ("ground ginger").
  if (!respelt && c.spelling === 1 && wordsOf(c.text).length >= c.words) {
    const literal = result.signals?.evidence === 'literal' && result.abstain == null && result.ingredient === c.ingredient
    return literal ? { suggest: null, settled: { ingredient: result.ingredient, quantity: result.quantity, unit: canonical(result.unit), grams: result.grams, also: [] } } : none
  }
  if (fromModel && c.spelling === 1) return none
  if (respelt ? c.ingredient !== shown.ingredient : !likely(c, !!enc)) return none
  const fixed = ctx.index.clean(c)
  const again = sameWords(fixed, foodWords(text, ctx.units)) && ambiguousFor(fixed, `${fixed} ${text}`)
  if (again) { const r = ask(again, fixed); if (r?.suggest) return r }
  const g = respelt ? shown.grams : grams(c.ingredient, quantity, unit)
  if (g == null || g > MAX_GRAMS) return none
  return { suggest: { kind: 'correction', phrase: foodWords(text, ctx.units) || phrase, options: [{ ingredient: c.ingredient, quantity, unit, grams: g, label: fixed, also: [] }] }, settled: null }

  // The parser quietly read a slip in an ambiguous word ("hazlenusts", "cherrys"), or knows it as an alias.
  function ambiguousAfterTypo() {
    const known = ctx.index.clean({ text: phrase, ingredient: shown.ingredient })
    let fixed = known !== phrase.toLowerCase() ? known : null
    if (!fixed && /typo|repair|fuzzy/.test(`${result.signals?.matchTier} ${result.signals?.evidence}`)) {
      const c = bestCorrection(foodWords(text, ctx.units), enc, ctx.index)
      if (c?.ingredient === shown.ingredient) fixed = ctx.index.clean(c)
    }
    const list = fixed && sameWords(fixed, phrase) ? ambiguousFor(fixed, `${fixed} ${text}`) : null
    return list?.some(o => o.ingredient === shown.ingredient) ? ask(list, fixed) : null
  }
}
