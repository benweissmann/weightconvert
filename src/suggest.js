// "Did you mean": decides when a line deserves a second look and what to offer.
//
//   { kind: 'ingredient' | 'correction', phrase, options: [{ ingredient, quantity, unit, grams, label, also }] }
//
// 'ingredient'  the food word covers several rows of clearly different weight ("coconut", "kosher salt").
//               These come from data/ambiguous.json, never from the model: it was trained on house defaults, so
//               it is certain about "nuts" and its probabilities say nothing about ambiguity.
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

// ─── Amounts ───────────────────────────────────────────────────────
// "coconut, not sweetened" rules a reading out, and we do not work out which
const NEGATED = /\b(?:not(?! sure)|no|without|except|isn't)\b/i
const CONTAINERS = new Set('can tin bag box package pkg packet pack jar pouch bottle block brick tub carton bar container case tube sleeve stick'.split(' '))

const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11,
  twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, half: '1/2', third: '1/3', thirds: '1/3', quarter: '1/4', quarters: '1/4' }
const UNICODE = { '½': '1/2', '¼': '1/4', '¾': '3/4', '⅓': '1/3', '⅔': '2/3', '⅛': '1/8', '⅜': '3/8', '⅝': '5/8', '⅞': '7/8' }
const NUM = String.raw`(?:\d+[ -]\d+/\d+|\d+/\d+|\d*\.\d+|\d+)`
function digits(text) {
  return prepText(String(text)).toLowerCase()      // "T" is a tablespoon, "t" a teaspoon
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

// Is the amount one plain number? Ranges, "2 8 oz", "11/2 cups", "13 cup" (a lost slash?) and spoons can be read in
// more than one way. Such a line gets no suggestion, so it shows what the parser and the router make of it.
export function plainAmount(text) {
  const t = digits(text), m = new RegExp(NUM).exec(t)
  if (!m || /\bspoon(?:s|fuls?|sful)?\b/.test(t)) return !/\bspoon/.test(t)
  const rest = t.slice(m.index + m[0].length)
  return !/\d/.test(t.slice(0, m.index) + rest) && !/^\d{2,}\/|\/(?!(?:2|3|4|8|16)$)/.test(m[0])
    && !(/^(?:12|13|14|18|23|34)$/.test(m[0]) && /^ ?(?:cup|teaspoon|tablespoon)\b/.test(rest))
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
    // letters only are compared, so "00 flour" would take the place of "flour"
    if (f.flat.length < 3 || seen.has(f.flat) || /\d/.test(text.split('(')[0])) return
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
  out.written = w => uses.has(w)           // in any name or alias, however rare
  for (const [w, n] of [...uses]) uses.set(singular(w), Math.max(n, uses.get(singular(w)) ?? 0))
  out.clean = ({ text, ingredient }) => wordsOf(text).every(w => uses.get(w) >= 4 || uses.get(singular(w)) >= 4) ? text.split(/ ?\(/)[0].toLowerCase() : ingredient.split(/ ?[(;,]/)[0].toLowerCase()
  return out
}

// The words of the line that are not its amount: "a cup of dry keen wah, please" → "dry keen wah".
export function foodWords(text, units) {
  const t = digits(text).replace(/\([^)]*\d[^)]*\)/g, ' ').replace(/\d+(?:[./]\d+)?/g, m => ` ${m} `)
  const out = wordsOf(t).filter(w => /[a-z]/.test(w) && !NOISE.has(w))
  // units and containers are dropped up to the first food word, and never when nothing else would be left
  const isUnit = w => units.lookup[w] || units.lookup[w.replace(/s$/, '')] || CONTAINERS.has(singular(w))
  const amounts = out.filter(isUnit)
  const left = out.filter(w => !isUnit(w) || amounts.indexOf(w) > 1)
  return left.join(' ')
}

// A misspelt unit is not a food word: "stikz" in "2 stikz of butter", "table spoonz" in "2 table spoonz honey". It
// stands next to the number (or in front of the food: "a cuup of flour"), no other unit is there, more words follow,
// no food we know is written with it, and it is spelt like the unit that the model read, or very much like any unit.
// Returns its words and the units they may be, or null.
export function unitSlip(text, units, index, unit = null) {
  const words = foodWords(text, units).split(' ')
  if (words.length < 2 || wordsOf(digits(text)).some(w => units.lookup[w])) return null
  const names = Object.keys(units.lookup).filter(u => u.length >= 3)
  const like = test => new Set(names.filter(test).map(u => units.lookup[u].canonical))
  const at = Math.max(0, words.indexOf(/\d\s*-?\s*([a-z]+)/.exec(digits(text))?.[1]))
  const pair = words.slice(at, at + 2)
  const joined = like(u => u.length >= 6 && similar(pair.join(''), u) >= 0.8)
  if (words.length > 2 && joined.size) return { words: pair, units: joined }
  const word = words[at]
  if (word.length < 3 || index.known(singular(word)) || index.written(word) || OTHER_FOODS.has(singular(word)) || DESCRIPTORS.has(word)) return null
  // only the units it is most like: "teespoon" is not a tablespoon
  const likeness = u => { const spelt = similar(word, u); return spelt >= 0.5 ? Math.max(spelt, similar(sound(word), sound(u))) : 0 }
  const best = Math.max(...names.map(likeness))
  const near = like(u => likeness(u) >= Math.max(best - 0.05, units.lookup[u].canonical === unit ? 0.6 : 0.75))
  return near.size ? { words: [word], units: near } : null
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

// Does the entry hold a word that nothing on the line stands for? "sweet butter" does, for "buttr".
function adds(phrase, fixed) {
  const parts = t => wordsOf(t).filter(w => !NOISE.has(w)).flatMap(w => w.split('-')).map(w => singular(w.replace(/[^a-z0-9]/g, ''))).filter(Boolean)
  const said = parts(phrase), entry = parts(fixed)
  const left = said.filter(w => !entry.includes(w) && !DESCRIPTORS.has(w))
  const heard = [...left, left.join('')]          // "semi leena" together stand for "semolina"
  const like = (a, b) => Math.max(similar(a, b), similar(sound(a), sound(b))) >= 0.6
  return entry.some(e => !said.includes(e) && !heard.some(w => w && like(w, e)))
}

// What to call the entry in a correction: the spelling that matched, unless it adds a word; then the closest one that
// does not ("semolina", not "semolina flour", for "semi leena"), or else the entry's own name. Null when nothing was misspelt.
export function properName(phrase, c, index) {
  const matched = index.clean(c)
  if (!respells(phrase, matched)) return null
  if (!adds(phrase, matched)) return matched
  const f = formOf(phrase)
  const names = [...new Set(index.filter(e => e.ingredient === c.ingredient).map(index.clean))].filter(n => respells(phrase, n))
  const close = n => { const e = formOf(n); return similar(f.flat, e.flat) + similar(f.sound, e.sound) }
  const own = c.ingredient.split(/ ?[(;,]/)[0].toLowerCase()
  return names.filter(n => !adds(phrase, n)).sort((a, b) => close(b) - close(a))[0] ?? (names.includes(own) ? own : null)
}

// May the line be a slip for this entry? A word of it is respelt, and nothing on the line names another food or
// rules the entry out.
const explains = (text, line, c, index) => !NEGATED.test(text) && !namesAnother(line, c, index) && respells(line, c.text)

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
  const slip = unitSlip(text, ctx.units, ctx.index, enc?.unit)
  const foodOnly = s => s.split(' ').filter(w => !slip?.words.includes(w.toLowerCase())).join(' ')
  const phrase = foodOnly(result.debug?.ingredientPhrase ?? ''), line = foodOnly(foodWords(text, ctx.units))
  const canonical = u => u == null ? null : ctx.units.lookup[u]?.canonical ?? u
  const grams = (ingredient, q, u) => gramsFor(ctx.byName.get(ingredient), q, u, ctx.unitsByCanonical, text)
  if (result.abstain === 'multiple-ingredients' || !plainAmount(text)) return none
  // An amount the parser found contradictory is not touched either; one it did not find may come from a sure model.
  if (['ambiguous-amount', 'unknown-unit', 'out-of-range'].includes(result.abstain)) return none
  const sureAmount = enc && enc.p[1] >= SURE && enc.p[2] >= SURE
  const quantity = shown?.quantity ?? result.quantity ?? (sureAmount ? enc.rawQuantity : null) ?? null
  const unit = shown ? canonical(shown.unit) : result.quantity != null ? canonical(result.unit) : enc?.rawUnit ?? null
  // A misspelt unit has to be one it is spelt like: "2 cuup egs" is not two eggs, nor "a poud of buttr" a teaspoon.
  if (quantity == null || (slip && !slip.units.has(unit))) return none
  if (slip && result.quantity == null && quantity !== 1) return none       // "a onces of rye" is not two
  const fromModel = shown && enc && shown === enc && result.abstain != null

  // food
  const ask = (list, said, narrowed = false) => {
    // The data is served apart from the code and may be older: rows it lacks are not offered, and what is left of
    // a question is not an answer.
    const rows = list.filter(o => ctx.byName.has(o.ingredient))
    if (rows.length < list.length) narrowed = true
    let options = rows.map(o => ({ ingredient: o.ingredient, quantity, unit, grams: grams(o.ingredient, quantity, unit), label: o.label }))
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
  const c = bestCorrection(line, enc, ctx.index)
  if (!c) return none
  // Spelt as we know it, so there is nothing to correct. The router doubted a line the parser read letter for
  // letter: the parser's reading stands. Otherwise the line says more than the name ("ground ginger").
  if (!respelt && c.spelling === 1 && wordsOf(c.text).length >= c.words) {
    // Only the unit was misspelt ("a cuup of flour"), and the model reads the same food.
    if (slip && !shown && enc?.ingredient === c.ingredient && enc.p[0] >= SURE && !NEGATED.test(text)) {
      const g = grams(c.ingredient, quantity, unit)
      if (g != null && g <= MAX_GRAMS) return { suggest: null, settled: { ingredient: c.ingredient, quantity, unit, grams: g, also: [] } }
    }
    const literal = result.signals?.evidence === 'literal' && result.abstain == null && result.ingredient === c.ingredient
    return literal ? { suggest: null, settled: { ingredient: result.ingredient, quantity: result.quantity, unit: canonical(result.unit), grams: result.grams, also: [] } } : none
  }
  if (fromModel && c.spelling === 1) return none
  const fixed = properName(line, c, ctx.index)
  if (!fixed || (respelt && !fromModel ? !respells(line, c.text) : !explains(text, line, c, ctx.index))) return none
  // "gram flor", "cup for cup flor": with a unit word, the line names another food
  const all = wordsOf(text), longer = e => e.text.endsWith(` ${fixed}`) && wordsOf(e.text.slice(0, -fixed.length))
  if (ctx.index.some(e => e.ingredient !== c.ingredient && longer(e) && longer(e).some(w => ctx.units.lookup[w]) && longer(e).every(w => all.includes(w)))) return none
  if (respelt ? c.ingredient !== shown.ingredient : !likely(c, !!enc)) return none
  const again = sameWords(fixed, line) && ambiguousFor(fixed, `${fixed} ${text}`)
  if (again) { const r = ask(again, fixed); if (r?.suggest) return r }
  const g = respelt ? shown.grams : grams(c.ingredient, quantity, unit)
  if (g == null || g > MAX_GRAMS) return none
  return { suggest: { kind: 'correction', phrase: line || phrase, options: [{ ingredient: c.ingredient, quantity, unit, grams: g, label: fixed, also: [] }] }, settled: null }

  // The parser quietly read a slip in an ambiguous word ("hazlenusts", "cherrys"), or knows it as an alias.
  function ambiguousAfterTypo() {
    const known = ctx.index.clean({ text: phrase, ingredient: shown.ingredient })
    let fixed = known !== phrase.toLowerCase() ? known : null
    if (!fixed && /typo|repair|fuzzy/.test(`${result.signals?.matchTier} ${result.signals?.evidence}`)) {
      const c = bestCorrection(line, enc, ctx.index)
      if (c?.ingredient === shown.ingredient) fixed = ctx.index.clean(c)
    }
    const list = fixed && sameWords(fixed, phrase) ? ambiguousFor(fixed, `${fixed} ${text}`) : null
    return list?.some(o => o.ingredient === shown.ingredient) ? ask(list, fixed) : null
  }
}
