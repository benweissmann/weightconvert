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
import { gramsFor, notFood, parserView } from './router.js'
import { parse } from './pipeline-a.js'
import { prepText } from './encoder.js'
import { OTHER_FOODS } from './other-foods.js'

const SAME = 0.05            // weights this close are the same option
const DIFFERENT = 0.1        // a question is worth asking only when the options differ by more than this
const MAX_OPTIONS = 4
const SURE = 0.9            // the model's probability for its ingredient
const MAX_GRAMS = 20000     // a correction to more than this rests on a misread amount

const NOISE = new Set(('a an the of some about around roughly like maybe please thanks um uh er hmm so just say worth that this ' +
  'my your i need needs want got have with for in into stuff kind sort type any other plain regular recipe says calls add use using spoon spoons spoonful spoonfuls spoonsful big small heaped heaping level').split(' '))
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
  if (NEGATED.test(text)) return null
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
// "coconut, not sweetened" rules a reading out, and we do not work out which
const NEGATED = /\b(?:not(?! sure)|no|without|except|isn't)\b/i
const CONTAINERS = new Set('can tin bag box package pkg packet pack jar bottle block brick tub carton bar container case tube sleeve stick'.split(' '))
const SCOOPS = new Set('scoop measure serving portion batch bowl cup'.split(' '))
const isContainer = w => [w, w.replace(/s$/, ''), w.replace(/es$/, '')].some(x => CONTAINERS.has(x))
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, half: '1/2', third: '1/3', thirds: '1/3', quarter: '1/4', quarters: '1/4' }
const BIG_NUMBER = /\b(?:twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/i
const UNICODE = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }
const NUM = String.raw`(?:\d+[ -]\d+/\d+|\d+/\d+|\d*\.\d+|\d+)`
const FRACTION_TAIL = String.raw`(?:1/2|1/3|2/3|1/4|3/4|1/8|3/8|5/8|7/8)`
const value = s => {
  const m = /^(?:(\d+)[ -])?(\d+)\/(\d+)$/.exec(s)
  return m ? Number(m[1] ?? 0) + m[2] / m[3] : Number(s)
}
function digits(text) {
  return prepText(String(text)).toLowerCase()      // "T" is a tablespoon, "t" a teaspoon
    .replace(/[½¼¾⅓⅔⅛⅜⅝⅞]/g, (c, i, s) => (/\d/.test(s[i - 1] ?? '') ? ' ' : '') + UNICODE[c])
    .replace(/\bone[ -](?=(half|third|quarter)\b)/g, '')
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
  if (BIG_NUMBER.test(text)) return null       // "twenty five grams" is one number, which the parser reads
  let t = digits(text)
  const unitAt = s => {
    const m = /^\s*-?\s*(fl(?:uid)?\.? ?oz\.?|fluid ounces?|[a-z]+)\b/.exec(s)
    const u = m && (units.lookup[m[1]] ?? units.lookup[m[1].replace(/\.$/, '')] ?? units.lookup[m[1].replace(/s$/, '')])
    return u ? { ...u, word: m[1] } : null
  }
  // `corrects`: the parser takes the line at its word, and that word is a typing slip
  const read = (list, unit, corrects = false) => {
    const out = []
    for (const [quantity, label] of list) {
      if (quantity > 0 && !out.some(o => Math.abs(o.quantity - quantity) < 0.01)) out.push({ quantity, unit, label: label ?? amountLabel(quantity, unit), corrects })
    }
    return out.length > 1 ? out : null
  }
  // The numbers looked at must be the only ones: "2 cups flour plus 1-2 tbsp", "1 lb 8 to 10 oz" and
  // "1 cup butter (1-2 sticks)" are more than one measure, and the parser adds those up.
  const find = pattern => {
    const m = new RegExp(pattern).exec(t)
    return m && !/\d/.test(t.slice(0, m.index)) && !/\d/.test(t.slice(m.index + m[0].length)) ? { m, after: t.slice(m.index + m[0].length) } : null
  }
  // "2 1-cup scoops", "a 12 cup bag": the measure is the size of a thing, and the parser multiplies those
  const sizeOf = (u, after) => {
    const next = wordsOf(after.slice(after.indexOf(u.word) + u.word.length))[0] ?? ''
    return isContainer(next) || SCOOPS.has(next.replace(/s$/, '')) ? next : null
  }
  // A slash can only get lost in typing: "fourteen tablespoons" is fourteen.
  const typed = n => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text)
  const isWeight = u => u.massG || u.canonical === 'fluid_ounce' || u.canonical === 'milliliter'
  let f

  // "2-8 oz packages": two packages of 8 oz. A size range ("10-12 oz bags", "a 2-3 lb bag") has its ends close
  // together, and nobody counts many packages with a hyphen. In between ("2-3 lb bags") the range leads.
  let times = []
  f = find(`(\\d+) ?[-–—] ?(${NUM})`)
  if (f) {
    const a = Number(f.m[1]), b = value(f.m[2]), u = unitAt(f.after), box = u && isWeight(u) && sizeOf(u, f.after)
    if (box && b >= 1) {
      const c = u.canonical, product = [a * b, `${a} × ${amountLabel(b, c)}`]
      const count = a <= 4 && b >= (a === 1 ? 4 : 2 * a) && (a === 1 || box.endsWith('s'))
      if (a > b) return a <= 24 ? read([product, [b]], c, true) : null
      if (count) return read([product, [(a + b) / 2, `${a}–${niceNumber(b)} ${unitWord(c, b)}`], [b]], c, true)
      if (a > 1 && a <= 6 && !/\ban? $/.test(t.slice(0, f.m.index))) times = [product]
    }
  }

  // "2 or 3 cups", "1-2 tbsp": the app answers with the middle; both ends are offered
  f = find(`(${NUM}) ?(?:-|–|—|to|or) ?(${NUM})`)
  if (f) {
    const a = value(f.m[1]), b = value(f.m[2]), u = unitAt(f.after)
    // "1-1/2 cups" is one and a half
    const mixed = /^\d+$/.test(f.m[1]) && b < 1
    if (!mixed && a < b && b <= 4 * a) {
      const c = u?.canonical ?? null
      return read([[(a + b) / 2, `${niceNumber(a)}–${niceNumber(b)} ${unitWord(c, b)}`.trim()], [a], [b], ...times], c)
    }
    return null
  }

  // "11/2 cups": 1 1/2 with the space lost (nobody writes eleven halves)
  f = find(`(\\d)(${FRACTION_TAIL})`)
  if (f) {
    const u = unitAt(f.after), [, whole, rest] = f.m
    return u ? read([[Number(whole) + value(rest)], [value(whole + rest), `${whole}${rest} ${unitWord(u.canonical, 2)}`]], u.canonical, true) : null
  }

  // "13 cup": a lost slash, given away by the singular unit. Twelve cups and any number of teaspoons are amounts
  // in their own right, so there the line is taken at its word first (and nobody measures ⅓ tablespoon).
  const SLASHLESS = '(12|13|14|18|23|34)'
  f = find(SLASHLESS)
  if (f) {
    const u = unitAt(f.after), [n, d] = f.m[1]
    if (!u || !/^(cup|teaspoon)$/.test(u.word) || !typed(f.m[1]) || sizeOf(u, f.after)) return null
    const slip = u.word === 'cup' && f.m[1] !== '12'
    return read(slip ? [[n / d], [Number(n + d)]] : [[Number(n + d)], [n / d]], u.canonical, slip)
  }

  // "2 12 cups": 2 1/2 with the slash lost
  f = find(`(\\d) ${SLASHLESS}`)
  if (f) {
    const u = unitAt(f.after), [n, d] = f.m[2]
    if (u && !isWeight(u) && typed(f.m[2])) return sizeOf(u, f.after) ? null : read([[Number(f.m[1]) + n / d], [Number(n + d)]], u.canonical)
  }

  // "1 1 2 cups": 1 1/2 dictated number by number
  f = find('(\\d) ([1-3]) ([2348])')
  if (f) {
    const u = unitAt(f.after), [, whole, n, d] = f.m.map(Number)
    return u && n < d ? read([[whole + n / d], [d]], u.canonical) : null
  }

  // two numbers side by side
  f = find(`(\\d+) (${NUM})`)
  if (f) {
    const a = Number(f.m[1]), b = value(f.m[2]), u = unitAt(f.after)
    if (!u) return null
    const c = u.canonical
    if (!isWeight(u) && sizeOf(u, f.after)) return null
    const product = [a * b, `${a} × ${amountLabel(b, c)}`]
    // "2 half cups" (said as such, not "two and a half"): two halves, or two and a half. "two one half cups" is the
    // other way round: that is how "two and one half" sounds with the "and" lost.
    if (/^\d+\/\d+$/.test(f.m[2])) {
      const said = /\b(?:\d+|one|two|three|four|five|six)[\s-]+(?:half|quarter|third|two[ -]thirds?|three[ -]quarters?)\b/i.test(text)
      const lost = /\w\s+one\s+(?:half|quarter|third)\b/i.test(text)
      if (lost) return read([[a + b], a > 1 ? product : [b]], c)
      return said && a > 1 ? read([product, [a + b]], c) : null
    }
    // "2 .5 cups", "2 1 1/2 cups": the rest of a mixed number, set apart or said twice
    if (b < 1) return read([[a + b], product, [b]], c)
    if (/[/]/.test(f.m[2])) return read([[a + b % 1], [b], a === 1 ? [b % 1] : product], c)
    if (isWeight(u)) {
      // "one 14 oz can", "two 8 oz packages": the parser reads these
      if (a === 1 || wordsOf(t).some(isContainer)) return null
      return a <= 24 && b >= 1 ? read([[a * b, `${a} × ${amountLabel(b, c)}`], [b]], c) : null
    }
    if (b === 1) return read([[a, `${a} × ${amountLabel(1, c)}`], [1]], c)
    // a third of a cup is common, a third of a tablespoon is not; "2 3 cups" is more often two to three
    const fraction = Number.isInteger(b) && a < b && [2, 3, 4, 8].includes(b) && (c !== 'tablespoon' || b === 2)
    const range = b > a && b - a <= 1
    const plural = u.word.endsWith('s')
    const ends = range ? [[a], [b]] : [[b]]
    return read(fraction ? (plural && range ? [...ends, [a / b]] : [[a / b], ...ends]) : range ? ends : [[b], [a]], c)
  }

  // "2 spoons of honey"
  t = t.replace(/\b1\/2 an? (?=(?:\w+ )?spoon)/, '1/2 ')
  if (!/\d/.test(t)) t = t.replace(/\ban? (?=(?:\w+ )?spoon)/, '1 ')
  f = find(`(${NUM})\\s+(?:big |small |heaped |heaping |level )?(?:spoons?|spoonfuls?|spoonsful)\\b`)
  if (f) return ['tablespoon', 'teaspoon'].map(unit => ({ quantity: value(f.m[1]), unit, label: amountLabel(value(f.m[1]), unit), corrects: false }))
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
  const own = new Set(ingredients.flatMap(i => wordsOf(i.name)).map(singular))
  out.own = w => own.has(w)                // a word of one of our names
  out.known = w => uses.get(w) >= 4
  for (const [w, n] of [...uses]) uses.set(singular(w), Math.max(n, uses.get(singular(w)) ?? 0))
  out.clean = ({ text, ingredient }) => wordsOf(text).every(w => uses.get(w) >= 4 || uses.get(singular(w)) >= 4) ? text.split(/ ?\(/)[0].toLowerCase() : ingredient.split(/ ?[(;,]/)[0].toLowerCase()
  return out
}

// The words of the line that are not its amount: "a cup of dry keen wah, please" → "dry keen wah".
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

// Does the line hold a proper word that the entry does not account for? "celery salt" is not celery, "smoked
// almonds" are not sliced almonds, and "blackberries" is not a slip for blueberries.
function namesAnother(phrase, c, index) {
  const has = wordsOf(`${c.text} ${c.ingredient}`).map(singular), entry = formOf(c.text), split = wordsOf(phrase).length > entry.words.length
  return wordsOf(phrase).some(word => {
    const w = singular(word)
    if (NOISE.has(word) || has.includes(w)) return false
    if (OTHER_FOODS.has(word) || OTHER_FOODS.has(w)) return true
    if (DESCRIPTORS.has(word)) return true
    // a real word can still be what was heard ("all purpose flower"), or a piece of it ("semi leena")
    if (!index.known(w) || (split && sound(w).length > 2 && entry.sound.includes(sound(w)))) return false
    return index.own(w) || !has.some(h => Math.max(similar(w, h), similar(sound(w), sound(h))) >= 0.7)
  })
}

// A correction corrects something: a word of the line that the entry spells otherwise. "hershey's cocoa" only says
// more than "cocoa", and "garbanzos" only says less than "garbanzo flour".
const bare = w => singular(w.replace(/[^a-z]/g, ''))
function respells(phrase, fixed) {
  const said = wordsOf(phrase).filter(w => !NOISE.has(w)).map(bare), entry = wordsOf(fixed).map(bare)
  return said.some(w => !entry.includes(w)) && entry.some(w => !said.includes(w))
}

// May the line be a slip for this entry? A word of it is respelt, and nothing on the line names another food or
// rules the entry out.
function explains(text, c, ctx) {
  const line = foodWords(text, ctx.units)
  return !NEGATED.test(text) && !namesAnother(line, c, ctx.index) && respells(line, ctx.index.clean(c)) && respells(line, c.text)
}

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
    const own = phrase.replace(/^([a-z]+) (?:of )?(?=\S)/, (m, w) => isContainer(w) ? '' : m)
    // Without an answer the parser may have stopped at the amount, before it doubted the food: "2 half cups celery
    // salt" says nothing about celery salt. What it makes of the food alone does.
    const alone = shown && shown !== enc ? result : own ? parse(`1 cup ${foodWords(text, ctx.units)}`) : null
    const par = alone && parserView(alone, canonical)
    // the router took the parser's food back ("hot sauce" as pizza sauce)
    const doubted = !shown && enc && (notFood(enc) || parserView(result, canonical).shown)
    const sureName = /^(literal|m:(exact|stem|bag|squash))/.test(alone?.signals?.evidence ?? '')
    let ingredient = shown?.ingredient ?? (par?.shown && !doubted ? par.ingredient : null), slip = null
    // A word with several meanings counts as its first; a slip is shown as one. Anything else the parser declined
    // stays unanswered: an amount question never weighs another food unsaid.
    if (!ingredient) ingredient = ambiguousFor(foodWords(text, ctx.units), text)?.[0].ingredient
    if (!ingredient || shown === enc) {
      const c = bestCorrection(foodWords(text, ctx.units), enc, ctx.index)
      if (c && c.spelling < 1 && likely(c, !!enc) && (!ingredient || c.ingredient === ingredient) && explains(text, c, ctx)) {
        ingredient = c.ingredient
        slip = { said: foodWords(text, ctx.units), fixed: ctx.index.clean(c) }
      }
    }
    if (ingredient) {
      const options = readings.map(r => ({ ingredient, quantity: r.quantity, unit: r.unit, grams: grams(ingredient, r.quantity, r.unit), label: r.label }))
        .filter(o => o.grams != null).map(o => ({ ...o, also: [] }))
      // The parser's answer must be among the options and leads them, unless it took a typing slip at its word.
      // The model does not know about readings, so its answer does not count here.
      const parsed = shown && shown !== enc && !readings[0].corrects ? shown : null
      const at = parsed ? options.findIndex(o => differ(o.grams, parsed.grams) <= SAME) : 0
      if (at > 0) options.unshift(...options.splice(at, 1))
      // nor is the model's own amount lost, when the parser had none
      if (shown && shown === enc && !options.some(o => differ(o.grams, shown.grams) <= SAME)) options.push({ ingredient, quantity: shown.quantity, unit: canonical(shown.unit), grams: shown.grams, label: amountLabel(shown.quantity, canonical(shown.unit)), also: [] })
      const name = slip ? slip.fixed : sureName && own && par.shown && ingredient === par.ingredient ? own : ingredient.toLowerCase()
      if (at >= 0 && options.length > 1 && worthAsking(options)) return { suggest: { kind: 'amount', phrase: name, ...(slip && slip.said !== slip.fixed ? { struck: slip.said } : {}), options: options.slice(0, MAX_OPTIONS) }, settled: null }
    }
  }

  // An amount the parser found contradictory stays unanswered; one it did not find may come from a sure model.
  if (!shown && (result.abstain === 'ambiguous-amount' || result.abstain === 'unknown-unit' || result.abstain === 'out-of-range')) return none
  const sureAmount = enc && enc.p[1] >= SURE && enc.p[2] >= SURE
  const quantity = shown?.quantity ?? result.quantity ?? (sureAmount ? enc.rawQuantity : null) ?? null
  const unit = shown ? canonical(shown.unit) : result.quantity != null ? canonical(result.unit) : enc?.rawUnit ?? null
  if (quantity == null) return none
  const fromModel = shown && enc && shown === enc && result.abstain != null && result.abstain !== 'ambiguous-amount'

  // food
  const ask = (list, said, narrowed = false) => {
    let options = list.map(o => ({ ingredient: o.ingredient, quantity, unit, grams: grams(o.ingredient, quantity, unit), label: o.label }))
    // the house default leads, so that the answer does not change when the question appears
    if (shown && !fromModel) options.sort((a, b) => (b.ingredient === shown.ingredient) - (a.ingredient === shown.ingredient))
    options = mergeSame(options)
    if (!options.length) return null
    if (worthAsking(options)) return { suggest: { kind: 'ingredient', phrase: said, options }, settled: null }
    // The parser knows every row; when it declined and only one is left, that row did not fit what was said.
    return shown || narrowed ? none : { suggest: null, settled: options[0] }
  }
  const food = ambiguousFor(phrase, text)
  if (food) {
    const narrowed = food.length < (ambiguousFor(phrase)?.length ?? 0)
    // only the model answered, without knowing that the word is ambiguous ("coarse salt")
    if (fromModel && food.length > 1) return ask(food, phrase) ?? none
    // An answer from outside the options means the line said more than the ambiguous word.
    if (!shown || food.some(o => o.ingredient === shown.ingredient)) return ask(food, phrase, narrowed) ?? none
    if (/^l:(prefix|contains|fuzzy)/.test(result.signals?.evidence ?? '')) return ask(food, phrase) ?? none
  }

  // spelling
  // An answer that rests on a respelt short word ("cookie batter" as cookie butter) is marked as a correction,
  // unless the model reads the line the same way. Plain typos ("cake flur") would otherwise all be marked.
  // So is an answer that only the model could give, for words the parser does not know ("shugar").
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
  const line = foodWords(text, ctx.units)
  const fixed = ctx.index.clean(c)
  if (respelt && !fromModel ? !respells(line, fixed) || !respells(line, c.text) : !explains(text, c, ctx)) return none
  if (respelt ? c.ingredient !== shown.ingredient : !likely(c, !!enc)) return none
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
