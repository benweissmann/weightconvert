// Amounts that can be read in more than one way: a short list of patterns, one sentence each. unclearAmount() returns
//
//   { kind: 'slip' | 'several' | 'hold', typed, options: [{ quantity, unit, label }], line, plain }
//
// or null when no pattern fits; the line is then read as it always was. Options are likeliest first.
//   'slip'     the typed amount is very likely a typing slip for options[0]
//   'several'  more than one reading, and options[0] is clearly the likeliest
//   'hold'     no reading is clearly the likeliest: no weight until the user picks one
// `line` is the same line with one option written plainly ("1 1/2 cups flour"), so that the parser, the model and the
// router can read the food as they do on any other line. `plain` is that option.
import { digits, amountLabel, niceNumber, CONTAINERS, NOISE } from './suggest.js'
import { gramsFor } from './router.js'

const NUM = String.raw`(\d+ \d+/\d+|\d+/\d+|\d*\.\d+|\d+)`
const FRACTION = String.raw`(1/2|1/3|2/3|1/4|3/4)`
const LOST_SLASH = { 12: '1/2', 13: '1/3', 14: '1/4', 23: '2/3', 34: '3/4' }
const value = s => s.split(' ').reduce((sum, p) => { const [a, b = 1] = p.split('/'); return sum + a / b }, 0)
const option = (quantity, unit, label = amountLabel(quantity, unit)) => ({ quantity, unit, label })
const times = (n, each, unit) => option(n * each, unit, `${niceNumber(n)} × ${amountLabel(each, unit)}`)
const middle = (a, b, unit) => ({ ...option((a + b) / 2, unit, `${niceNumber(a)} to ${amountLabel(b, unit)}`), middle: true })

// `u` is the canonical unit, `word` the unit as typed; `pack` is 'one' or 'several' when packages are named after it.
const PACKAGES = new Set([...CONTAINERS, 'envelope', 'sachet', 'glass'])
const SPOON_OR_CUP = ['cup', 'tablespoon', 'teaspoon'], WEIGHT = ['ounce', 'gram']
const PATTERNS = [
  // "11/2 cups": a whole number stuck to a common fraction has lost its space.
  [`([1-9])${FRACTION}`, ([, n, f], u, word) => SPOON_OR_CUP.includes(u)
    && ['slip', option(+n + value(f), u), option(value(n + f), u, `${n}${f} ${word}, as typed`)]],
  // "13 cup": a common fraction has lost its slash, if the unit is singular; "tsp" and "c" don't tell, nor does "12".
  // (12 to 34 tablespoons are common amounts.)
  ['(12|13|14|23|34)', ([, n], u, word) => ['cup', 'teaspoon', 'c', 'tsp'].includes(word)
    && [n !== '12' && word === u ? 'slip' : 'hold', option(value(LOST_SLASH[n]), u), option(+n, u, `${n} ${word}, as typed`)]],
  // "2 12 cups": the same after a whole number.
  ['([1-9]) (12|13|14|23|34)', ([, n, f], u) => SPOON_OR_CUP.includes(u)
    && ['slip', option(+n + value(LOST_SLASH[f]), u), option(+f, u)]],
  // "1-12 cup": the same with a dash, or a wide range.
  ['([1-9]) ?- ?(12|13|14|23|34)', ([, n, f], u) => SPOON_OR_CUP.includes(u) && f > 2 * n
    && ['hold', option(+n + value(LOST_SLASH[f]), u), middle(+n, +f, u)]],
  // "2 half cups": that many halves, or a lost "and a".
  ['([2-9]) half', ([, n], u) => u === 'cup' && ['several', times(+n, 0.5, u), option(+n + 0.5, u)]],
  // "2 or 3 cups", "2-3 cups": a range, weighed at its middle; "2-8 oz" and "2-3 oz packages" may also be that
  // many packages, and "1 to 14 cups" is an odd range.
  [`${NUM} ?(-|to|or) ?${NUM}`, ([, from, dash, to], u, word, pack) => {
    if (/^\d\d+\//.test(to)) return null                         // "1 to 11/2 cups"
    const a = value(from), b = value(to)
    if (!(b > a) || a <= 0) return null                         // "1-1/2 cups" is one and a half
    const far = b > 2 * a, both = [times(a, b, u), middle(a, b, u)], range = [middle(a, b, u), option(a, u), option(b, u)]
    if (SPOON_OR_CUP.includes(u)) return [far && b >= 12 ? 'hold' : 'several', ...range]
    if (pack === 'several' || pack && a < 5 || far && dash === '-') return ['hold', ...(far ? both : both.reverse())]
    return ['several', ...range]
  }],
  // "2 8 oz": two of 8 oz, when the count is up to 4 and the second number much larger; otherwise it may be a range
  // ("10 12 oz"), 2½ oz ("2 12 oz"), 1.5 g ("1 5 g"), or a number in thousands ("1 500 g").
  [`(\\d+) (\\d+|\\d*\\.\\d+)`, ([, count, size], u, word, pack) => {
    const n = +count, each = +size
    const slash = LOST_SLASH[size], thousands = u === 'gram' && /^\d{3}$/.test(size), point = /^(?:5|25|75)$/.test(size)
    // with "packages" it is clear, and "1 050 g" is neither
    if (!WEIGHT.includes(u) || pack || !n || !each || n > 12 || /^0\d/.test(size)) return null
    if (thousands) return ['hold', times(n, each, u), option(n * 1000 + each, u)]
    if (u === 'ounce' && slash && each > 2 * n) return ['hold', times(n, each, u), option(n + value(slash), u)]
    if (point && each > 2 * n) return ['hold', times(n, each, u), option(+`${n}.${size}`, u)]
    if (each < 1) return ['hold', times(n, each, u), option(n + each, u)]
    if (n <= 4 && each > 2 * n) return ['several', times(n, each, u), option(each, u)]
    return each > n && ['hold', middle(n, each, u), times(n, each, u), option(each, u)]
  }],
]

export function unclearAmount(text, units) {
  const t = digits(String(text).replace(/[‐-―]/g, '-'), true).trim()
  // The amount opens the line, but for words like "about", or closes it when it is a single number ("flour 11/2 cups").
  // Of two numbers after a food, the first may belong to the food ("flour type 55 500 g", "milk 2 half cup").
  const opens = before => before.split(' ').every(w => !w || NOISE.has(w))
  // "2 spoons of honey": tablespoons, or teaspoons.
  const goesOn = rest => /^ *(?:and|or|plus|minus)\b/.test(rest)          // "2-3 cups plus a tablespoon"
  const spoon = new RegExp(`^(\\D*?)(?<![\\w./])(?:${NUM}|an?) (?:spoons?|spoonfuls?|spoonsful)\\b(?= )(\\D*)$`).exec(t)
  if (spoon && opens(spoon[1]) && !goesOn(spoon[3]) && !/\b(?:tea|table|dessert|heap\w*|level|round\w*|tsp|tbsp|teaspoons?|tablespoons?)\b/.test(t)) {
    const n = spoon[2] ? value(spoon[2]) : 1
    return build('several', [option(n, 'tablespoon'), option(n, 'teaspoon')], t.slice(spoon[1].length, t.length - spoon[3].length), spoon[1], 'tbsp', spoon[3])
  }
  for (const [pattern, read] of PATTERNS) {
    const m = new RegExp(`^(\\D*?)(?<![\\w./-])(${pattern}) ?-?([a-z]+)\\b\\.?(\\D*)$`).exec(t)
    if (!m) continue
    const word = m[m.length - 2], rest = m[m.length - 1], unit = units.lookup[word]?.canonical
    if (!unit || !(opens(m[1]) || (!rest.trim() && !/[ -]/.test(m[2]))) || goesOn(rest)) continue
    const next = /^ *([a-z]+)/.exec(rest)?.[1] ?? '', one = next.replace(/(?<=x|ss)es$|s$/, '')
    const pack = PACKAGES.has(one) ? next === one ? 'one' : 'several' : null
    const found = read(m.slice(2), unit, word, pack)
    if (found) return build(found[0], found.slice(1), `${m[2]} ${word}`, m[1], word, pack ? rest.replace(/^ *[a-z]+( of)?/, '') : rest)
  }
  return null

  function build(kind, options, typed, before, word, rest) {
    const plain = options.find(o => !o.middle)
    return { kind, typed, options, plain, line: `${before}${plainly(plain.quantity)} ${word}${rest}` }
  }
}

// A quantity as the parser reads it best: "1 1/2", "0.25", "16".
function plainly(q) {
  const f = ['1/2', '1/3', '2/3', '1/4', '3/4', '1/8', '3/8', '5/8', '7/8'].find(f => Math.abs(value(f) - (q % 1)) < 1e-6)
  return f ? `${Math.floor(q) || ''} ${f}`.trim() : String(+q.toFixed(4))
}

// The options with their weights for one food. An option that weighs the same as an earlier one is no other reading
// ("1 8 oz"), and one without a weight is not offered.
export function weighed(options, ingredient, { byName, unitsByCanonical }) {
  const out = []
  for (const o of options) {
    const grams = gramsFor(byName.get(ingredient), o.quantity, o.unit, unitsByCanonical)
    if (grams > 0 && !out.some(x => Math.abs(x.grams - grams) < 0.01 * grams)) out.push({ ...o, grams })
  }
  return out
}
