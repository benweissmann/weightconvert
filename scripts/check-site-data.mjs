/**
 * Checks that a built or live site holds exactly the data in data/.
 *
 *   node scripts/check-site-data.mjs dist
 *   node scripts/check-site-data.mjs https://convert.fuzzy.codes
 *
 * The data is compiled into the entry script as JSON.parse(`...`) (the json option in vite.config.js).
 * A URL is retried for 12 minutes, because GitHub Pages lets caches keep a page for 10.
 */
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'

const FILES = ['ingredients.json', 'units.json', 'aliases.json', 'count-units.json', 'ambiguous.json']
const RETRY_MS = 20_000
const GIVE_UP_MS = 12 * 60_000

const site = process.argv[2]
if (!site) { console.error('usage: check-site-data.mjs <dist dir | https url>'); process.exit(2) }
const isUrl = /^https?:/.test(site)

async function read(file) {
  if (!isUrl) return readFileSync(`${site}/${file}`, 'utf8')
  const res = await fetch(`${site}/${file}`, { cache: 'no-store', signal: AbortSignal.timeout(30_000) })
  if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`)
  return res.text()
}

/** Undoes JavaScript string escapes (the minifier writes some characters, such as a non-breaking space, as \xA0). */
const NAMED = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0', '\n': '' }
const unescape = s => s.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|u\{([\da-f]+)\}|(.))/gis,
  (_, x, u, point, c) => c !== undefined ? NAMED[c] ?? c : String.fromCodePoint(parseInt(x ?? u ?? point, 16)))

/** Every value the script holds as JSON.parse(<string literal>). */
function embeddedJson(js) {
  const values = []
  for (const [, literal] of js.matchAll(/JSON\.parse\((`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")\)/gs)) {
    try { values.push(JSON.parse(unescape(literal.slice(1, -1)))) } catch { /* not one of ours */ }
  }
  return values
}

/** Returns the problems found; empty when the site matches. */
async function check() {
  const entry = (await read('index.html')).match(/<script[^>]*\bsrc="\/?(assets\/[^"]+\.js)"/)?.[1]
  if (!entry) return ['index.html has no entry script']
  const embedded = embeddedJson(await read(entry))
  return FILES
    .filter(f => {
      const expected = JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), 'utf8'))
      return !embedded.some(v => isDeepStrictEqual(v, expected))
    })
    .map(f => `${entry} does not hold the current data/${f}`)
}

const start = Date.now()
for (;;) {
  const problems = await check().catch(e => [e.message])
  if (!problems.length) { console.log(`${site} matches data/: ${FILES.join(', ')}`); break }
  console.error(problems.join('\n'))
  if (!isUrl || Date.now() - start > GIVE_UP_MS) { console.error(`${site} does not match data/`); process.exit(1) }
  await new Promise(r => setTimeout(r, RETRY_MS))
}
