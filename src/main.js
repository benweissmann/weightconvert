// Built into the bundle, so the page and its data always come from the same commit.
import ingredients from '../data/ingredients.json'
import units from '../data/units.json'
import aliases from '../data/aliases.json'
import { parse, loadData, resolveIngredient } from './pipeline-a.js'
// Note: resolveIngredient is used in showState(error) to give helpful messages
import EncoderWorker from './worker-enc.js?worker'
import { MODEL_ENABLED } from './config.js'
import { createVoiceInput } from './voice.js'
import { gramsEachFor } from './sizes.js'
import { route, sameAnswer, gramsFor, unitTable, notFood, parserView as toParserView, PARSER_MIN_CONFIDENCE } from './router.js'
import { suggest, spellingIndex, amountLabel } from './suggest.js'
import { unclearAmount, weighed } from './amounts.js'

loadData(ingredients, units, aliases)
const byName = new Map(ingredients.map(i => [i.name, i]))
const unitsByCanonical = unitTable(units)
const suggestContext = { byName, units, unitsByCanonical, index: spellingIndex(ingredients, aliases) }
const canonicalUnit = u => u == null ? null : (units.lookup[u]?.canonical ?? u)

// ─── Elements ─────────────────────────────────────────────────────────────────
const input          = document.getElementById('ingredientInput')
const clearBtn       = document.getElementById('clearBtn')
const micBtn         = document.getElementById('micBtn')
const stage          = document.getElementById('stage')
const stateEmpty     = document.getElementById('stateEmpty')
const stateResult    = document.getElementById('stateResult')
const stateError     = document.getElementById('stateError')
const sentence       = document.getElementById('sentence')
const readingMenu    = document.getElementById('readingMenu')
const weighedAs      = document.getElementById('weighedAs')
const whichAmount    = document.getElementById('whichAmount')
const gramDisplay    = document.querySelector('.gram-display')
const gramNumber     = document.getElementById('gramNumber')
const ingredientEl   = document.getElementById('ingredientResolved')
const parseTokens    = document.getElementById('parseTokens')
const sourceBadge    = document.getElementById('sourceBadge')
const debugPanel     = document.getElementById('debugPanel')
const debugGrid      = document.getElementById('debugGrid')
const debugSource    = document.getElementById('debugSource')
const debugCandidates = document.getElementById('debugCandidates')
const debugSlm       = document.getElementById('debugSlm')
const slmStatus      = document.getElementById('slmStatus')

// ─── SVG icons ────────────────────────────────────────────────────────────────
const ICON_DET = `<svg width="13" height="13" viewBox="0 0 12 12" fill="none" title="Deterministic">
  <rect x=".75" y=".75" width="4.5" height="4.5" rx=".75" stroke="currentColor" stroke-width="1.2"/>
  <rect x="6.75" y=".75" width="4.5" height="4.5" rx=".75" stroke="currentColor" stroke-width="1.2"/>
  <rect x=".75" y="6.75" width="4.5" height="4.5" rx=".75" stroke="currentColor" stroke-width="1.2"/>
  <rect x="6.75" y="6.75" width="4.5" height="4.5" rx=".75" stroke="currentColor" stroke-width="1.2"/>
</svg>`
const ICON_SLM = `<svg width="13" height="13" viewBox="0 0 12 12" fill="none" title="Language Model">
  <path d="M6 .5l1.2 3.8L11 6l-3.8 1.2L6 11l-1.2-3.8L1 6l3.8-1.2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
</svg>`

// ─── Encoder model ────────────────────────────────────────────────────────────
// 'loading' | 'ready' | 'failed'. Until it is ready, the parser answers alone.
let modelState  = 'loading'
let worker      = null
let pendingId   = null
let pendingTurn = null   // { text, result, par, speak } for the request in flight


function setModelStatus(state, title) {
  modelState = state
  slmStatus.dataset.state = state
  if (title) slmStatus.title = title
}

function startModel() {
  setModelStatus('loading', 'Model: loading…')
  worker = new EncoderWorker({ type: 'module' })
  worker.onerror = (e) => {
    console.error('[main] worker error:', e.message)
    setModelStatus('failed', 'Model unavailable')
    if (pendingId) { pendingId = null; parserOnly(pendingTurn) }
  }
  worker.onmessage = ({ data: msg }) => {
    if (msg.type === 'load:progress') {
      slmStatus.title = `Model: downloading ${Math.round(msg.progress * 100)}%`
    } else if (msg.type === 'load:done') {
      setModelStatus('ready', 'Model ready')
      // Answer again with the model, unless the user is already choosing between readings or was told the answer
      // aloud: what was heard and what is on screen stay the same. A dictated line without an answer still gets one.
      const line = lineOf(input.value)
      if (line && !(reading?.touched && reading.line === line) && dictated?.line !== line) runParse(input.value)
      // (silently while the user is already dictating the next one: the microphone would hear it)
      else if (line && dictated?.line === line && !dictated.answered) runParse(input.value, !micBtn.classList.contains('listening'))
    } else if (msg.type === 'load:error') {
      setModelStatus('failed', `Model unavailable: ${msg.error}`)
      console.warn('[model] load error:', msg.error)
    } else if (msg.type === 'parse:result' && msg.id === pendingId) {
      pendingId = null
      decide(pendingTurn, msg.result)
    } else if (msg.type === 'parse:error' && msg.id === pendingId) {
      console.warn('[model] parse error:', msg.error)
      pendingId = null
      parserOnly(pendingTurn)
    }
  }
  worker.postMessage({ type: 'load' })
}

// ─── Parse, route & render ────────────────────────────────────────────────────
let lastGrams = null
let shownLine = null     // the line whose weight is on screen
let checkingTimer = null
let dictated = null    // { line, answered } of the last dictated line, while it is still the line

const parserView = result => toParserView(result, canonicalUnit)

function runParse(text, speakResult = false) {
  clearTimeout(debounceTimer)      // typing just before dictating must not run the line again, silently
  clearTimeout(checkingTimer)
  stage.scrollTop = 0              // the answer is at the top; a list or an open Details may have left it scrolled away
  if (!text.trim()) {
    showState('empty')
    debugPanel.hidden = true       // it describes the line that is gone
    pendingId = null
    return
  }
  dictated = speakResult ? { line: lineOf(text), answered: false } : dictated?.line === lineOf(text) ? dictated : null
  // An amount with more than one reading: the food is read from the line with one of them written plainly.
  const amount = unclearAmount(text, units), line = amount?.line ?? text
  const result = parse(line)
  const turn = { text, line, amount, result, par: parserView(result), speak: speakResult }

  renderDebugDeterministic(result, amount && line)
  debugPanel.hidden = false

  if (modelState === 'ready') {
    // A slow model must not leave the weight of the previous line under the new one. A weight for this same line
    // (typed before the model was ready, or only a space added) stays.
    if (!turn.par.shown) checkingTimer = setTimeout(showChecking, 300)
    else if (shownLine !== lineOf(text)) checkingTimer = setTimeout(showChecking, 600)
    pendingId = `${Date.now()}-${Math.random()}`
    pendingTurn = turn
    worker.postMessage({ type: 'parse', id: pendingId, input: line })
  } else {
    if (modelState !== 'off') renderModelSection(modelState === 'loading' ? 'pending' : 'failed')
    parserOnly(turn)
  }
}

function parserOnly(turn) {
  clearTimeout(checkingTimer)
  const { line, result, par } = turn
  const s = suggest(line, result, par.shown ? par : null, null, suggestContext)
  if (s.suggest) showReading(turn, s.suggest, 'det')
  else if (s.settled) showAnswer(turn, plainResult(s.settled), 'det')
  else if (par.shown) showAnswer(turn, result, 'det')
  else showState('error', result)
}

function decide(turn, enc) {
  clearTimeout(checkingTimer)
  const { line, result, par } = turn
  enc.grams = gramsFor(byName.get(enc.ingredient), enc.quantity, enc.unit, unitsByCanonical, line)
  const d = route(line, enc, par)
  // When both read the input the same way, credit the parser.
  d.agrees = d.choice === 'enc' && sameAnswer(enc, par)
  const s = suggest(line, result, d.choice === 'enc' ? enc : d.choice === 'par' ? par : null, enc, suggestContext)
  renderModelSection(null, enc, d, s.suggest)

  if (s.suggest) showReading(turn, s.suggest, s.suggest.kind === 'correction' || (d.choice === 'enc' && !d.agrees) ? 'enc' : 'det')
  else if (s.settled) showAnswer(turn, plainResult(s.settled), 'det')
  else if (d.choice === 'par' || d.agrees) showAnswer(turn, result, 'det')
  else if (d.choice === 'enc') showAnswer(turn, plainResult(enc), 'enc')
  else showState('error', result, notFood(enc))
}

const plainResult = ({ quantity, unit, ingredient, grams }) => ({ quantity, unit, ingredient, grams, debug: {} })

function showAnswer(turn, result, source) {
  const { text, speak } = turn
  if (turn.amount) {
    const phrase = turn.result.debug?.ingredientPhrase || result.ingredient.split(/ ?[(;,]/)[0].toLowerCase()
    return showReading(turn, { kind: 'plain', phrase, options: [{ ...result, unit: canonicalUnit(result.unit), label: phrase, also: [] }] }, source)
  }
  if (said?.line === lineOf(text) && said.rejected && said.ingredient === result.ingredient) return showRejected(said.phrase)
  reading = null
  if (sentence.contains(document.activeElement) || readingMenu.contains(document.activeElement)) input.focus({ preventScroll: true })
  renderResult(result, source)
  shownLine = lineOf(text)
  const words = `${speakable(result.grams)} grams${result.ingredient ? ' of ' + result.ingredient : ''}`
  announce(words)
  if (speak) sayAnswer(words)
}
function sayAnswer(words) {
  if (dictated) dictated.answered = true
  speakText(words)
}

// For screen readers: the weight is drawn large, but nothing else says that it changed.
const statusEl = document.getElementById('status')
function announce(words) { if (statusEl.textContent !== words) statusEl.textContent = words }
function showMessage(html) {
  const el = stateError.querySelector('.error-message')
  el.innerHTML = html
  announce(el.textContent)
}

function showChecking() {
  showState('error', null)
  showMessage('Checking…')
}

// ─── "Did you mean": tap the word ─────────────────────────────────────────────
// The likeliest reading is the answer. What we are not sure of, the food or the amount, is a button in the sentence
// under it; tapping that lists the other readings. When no reading of the amount is clearly the likeliest, there is
// no weight until one is picked ("Which amount?").
//
// food    { kind: 'ingredient' | 'correction' | 'plain', phrase, options }; `chosen` is the option used
// amount  null when it is clear, else { kind, typed, options }; `chosenAmount` is null while no weight is shown
// open    the list that is open: 'food', 'amount' or null
let reading = null   // { food, chosen, amount, chosenAmount, open, source, touched, line }
// What the user already said about this line. It holds until the line itself changes, so that a trailing space or
// the model's later answer does not undo it.
let said = null      // { line, label, amount } for picks, { line, rejected: true, phrase, ingredient } for "Not that"
const lineOf = text => text.trim().replace(/\s+/g, ' ')   // case counts: T is a tablespoon

function showReading({ text, amount, speak }, food, source) {
  const line = lineOf(text), mine = said?.line === line ? said : null
  if (mine?.rejected) return mine.rejected === 'amount' ? showAmountRejected() : showRejected(food.phrase)
  if (amount) {
    const { plain } = amount, read = food.options[0]
    // the food was read from a plain line; if even that was misread, there is nothing to go by
    if (read.unit !== plain.unit || Math.abs(read.quantity - plain.quantity) > 0.01) return showAmountRejected()
    const options = weighed(amount.options, read.ingredient, suggestContext)
    if (!options.length) return showAmountRejected()
    amount = options.length > 1 ? { ...amount, options } : null
    if (!amount && food.kind === 'plain') return showAnswer({ text, speak, amount: null }, plainResult(read), source)
  }
  const at = (options, label) => label == null ? -1 : options.findIndex(o => o.label === label)
  const picked = at(food.options, mine?.label), pickedAmount = amount ? at(amount.options, mine?.amount) : -1
  const open = reading?.line === line ? reading.open : null
  reading = { food, amount, source, line, open,
    chosen: Math.max(picked, 0), chosenAmount: !amount || pickedAmount < 0 && amount.kind === 'hold' ? null : Math.max(pickedAmount, 0),
    touched: !!open || picked >= 0 || pickedAmount >= 0 }
  renderReading()
  announce(readingAloud())
  if (speak) sayAnswer(readingAloud())
}

const holding = () => !!reading.amount && reading.chosenAmount == null
// The food and amount in use, and what they weigh.
function inUse(food = reading.food.options[reading.chosen], amount = reading.amount?.options[reading.chosenAmount ?? 0]) {
  if (!amount) return food
  const { quantity, unit } = amount
  return { ...food, quantity, unit, grams: gramsFor(byName.get(food.ingredient), quantity, unit, unitsByCanonical, reading.line) }
}
const shortAmount = o => o.label.replace(', as typed', '')

function readingAloud() {
  const { food, amount } = reading, o = inUse()
  if (holding()) return aloud(`I'm not sure about the amount. Is it ${amount.options.map(shortAmount).join(', or ')}?`)
  const name = food.kind === 'ingredient' && amount ? `${o.label} ${food.phrase}` : o.label
  if (amount) return aloud(`${speakable(o.grams)} grams, for ${shortAmount(amount.options[reading.chosenAmount])} of ${name}`)
  return `${speakable(o.grams)} grams${food.kind === 'correction' ? ' of' : ', for'} ${name}`
}
const SPOKEN = { oz: 'ounces', tbsp: 'tablespoons', tsp: 'teaspoons', lb: 'pounds', g: 'grams', kg: 'kilograms', ml: 'milliliters', '×': 'times' }
const aloud = words => words.replace(/×|\b(?:oz|tbsp|tsp|lb|g|kg|ml)\b/g, w => SPOKEN[w])

const CARET = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 5l4 4 4-4"/></svg>'

function renderReading() {
  // the buttons are drawn anew: keep the keyboard focus where it was
  const focused = document.activeElement
  const focus = focused.id && sentence.contains(focused) ? '#' + focused.id
    : readingMenu.contains(focused) ? `[data-row="${focused.dataset.row}"]` : null
  const { food, amount, chosen, chosenAmount, open, source, line } = reading
  const o = inUse(), hold = holding(), listed = open ?? (hold ? 'amount' : null)
  if (hold) {
    showState('result')
    renderSource(byName.get(o.ingredient))
  } else renderResult(plainResult(o), source)
  gramDisplay.hidden = sourceBadge.hidden = hold
  whichAmount.hidden = !hold
  shownLine = hold ? null : line

  const word = (part, label) => `<button type="button" class="unsure-word" id="${part === 'food' ? 'unsureWord' : 'unsureAmount'}" data-open="${part}" aria-expanded="${open === part}" aria-controls="readingMenu">${escHtml(label)}${CARET}</button>`
  const struck = text => `<s>${escHtml(text)}</s> `
  sentence.innerHTML = (hold ? `<span class="typed-amount">${escHtml(amount.typed)}</span>`
    : amount ? (amount.kind === 'slip' && chosenAmount === 0 ? struck(amount.typed) : '') + word('amount', shortAmount(amount.options[chosenAmount]))
    : escHtml(amountLabel(o.quantity, o.unit))) + ' '
    + (food.kind === 'correction' ? struck(food.phrase) + word('food', o.label)
      : food.kind === 'ingredient' ? `${escHtml(food.phrase)}, ${word('food', o.label)}` : escHtml(food.phrase))
  weighedAs.textContent = hold ? `Food: ${o.ingredient}` : `Weighed as ${amountLabel(o.quantity, o.unit)} of ${o.ingredient}`

  const row = (attrs, text, grams) => `<button type="button" ${attrs}><span>${escHtml(capitalise(text))}</span>${grams == null ? '' : `<b>${displayGrams(grams)} g</b>`}</button>`
  // options of the same weight are one row, with all their names
  const names = x => food.kind === 'correction' ? x.ingredient : [x.label, ...x.also.map(a => a.label)].join('; ')
  readingMenu.innerHTML = listed === 'amount'
    ? amount.options.map((x, i) => row(`data-row="${i}" aria-pressed="${i === chosenAmount}"`, x.label + (x.middle ? ', the middle' : ''), inUse(undefined, x).grams)).join('') + row('data-row="reject"', 'Something else')
    : food.options.map((x, i) => row(`data-row="${i}" aria-pressed="${i === chosen}"`, names(x), hold ? null : inUse(x).grams)).join('')
      + (food.kind === 'correction' ? row('data-row="reject"', 'Not that, let me fix it') : '')
  ingredientEl.hidden = parseTokens.hidden = true
  sentence.hidden = weighedAs.hidden = false
  readingMenu.hidden = !listed
  readingMenu.dataset.list = listed ?? ''
  if (focus) (document.querySelector(focus) ?? sentence.querySelector('button') ?? input).focus({ preventScroll: true })
}

const capitalise = s => s.charAt(0).toUpperCase() + s.slice(1)

function setMenu(open, part = open) {
  if (!reading) return
  reading.open = open
  reading.touched = true
  renderReading()
  sentence.querySelector(`[data-open="${part}"]`)?.focus({ preventScroll: true })
  if (open) readingMenu.scrollIntoView({ block: 'nearest' })
}

// a new line: the open list is about the old one
function closeMenu() { if (reading?.open) { reading.open = null; renderReading() } }

sentence.addEventListener('click', e => {
  const part = e.target.closest('.unsure-word')?.dataset.open
  if (part) setMenu(reading.open === part ? null : part, part)
})
readingMenu.addEventListener('click', e => {
  const btn = e.target.closest('button')
  if (!btn || lineOf(input.value) !== reading.line) return      // the list of a line that has just been changed
  const part = readingMenu.dataset.list, { food, amount, line } = reading
  if (btn.dataset.row !== 'reject') {
    const i = Number(btn.dataset.row)
    if (part === 'amount') reading.chosenAmount = i
    else reading.chosen = i
    said = { ...(said?.line === line ? said : { line }), ...(part === 'amount' ? { amount: amount.options[i].label } : { label: food.options[i].label }) }
    window.speechSynthesis?.cancel()     // it may still be saying the first answer
    setMenu(null, part)
    announce(readingAloud())
    return
  }
  // "Not that": say so, and select the word in the input so that typing replaces it
  const phrase = part === 'amount' ? amount.typed : food.phrase
  said = part === 'amount' ? { line, rejected: 'amount' } : { line, rejected: true, phrase, ingredient: food.options[0].ingredient }
  if (part === 'amount') showAmountRejected()
  else showRejected(phrase)
  // (the phrase may be spelt out: "tbsp" for "T")
  const text = input.value.toLowerCase(), whole = text.indexOf(phrase), words = text.includes(phrase.split(' ')[0]) ? phrase.split(' ').filter(w => text.includes(w)) : []
  const from = whole >= 0 ? whole : text.indexOf(words[0]), last = words[words.length - 1]
  const to = whole >= 0 ? whole + phrase.length : (part === 'amount' ? text.indexOf(last, from) : text.lastIndexOf(last)) + (last?.length ?? 0)
  input.focus()
  if (from >= 0 && to > from) input.setSelectionRange(from, to)
  else input.select()
})
function showRejected(phrase) {
  showState('error', null)
  showMessage(`Not sure what <em>${escHtml(phrase)}</em> is`)
}
function showAmountRejected() {
  showState('error', null)
  showMessage('Not sure about the amount')
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && reading?.open) setMenu(null, reading.open) })

const TRY_FLOUR = 'try <em>1 cup flour</em>'
// Only suggest a line that works when typed: one the parser is sure of, since the router may turn down the rest.
const tryCupOf = phrase => {
  const line = `1 cup ${phrase}`, par = parserView(parse(line))
  return par.shown && par.conf >= 0.8 ? `try <em>${escHtml(line)}</em>` : TRY_FLOUR
}

function showState(name, failedResult, unknownFood = false) {
  if (name !== 'result') renderSource(null)
  stateEmpty.hidden  = name !== 'empty'
  stateResult.hidden = name !== 'result'
  stateError.hidden  = name !== 'error'
  if (name !== 'result') reading = shownLine = null
  if (name === 'empty') announce('')

  // On error, show what we did find in the error state
  if (name === 'error' && !failedResult) {
    showMessage(`Couldn't parse that —<br/> ${TRY_FLOUR}`)
  } else if (name === 'error') {
    const phrase = failedResult.debug?.ingredientPhrase
    const det = phrase ? resolveIngredient(phrase) : null
    const why = failedResult.abstain
    if (why === 'multiple-ingredients') {
      showMessage(`That looks like more than one ingredient —<br/> try one at a time`)
    } else if (why === 'ambiguous-amount' || why === 'out-of-range') {
      showMessage(`Not sure about the amount —<br/> ${TRY_FLOUR}`)
    } else if (!phrase && failedResult.quantity != null) {
      // the user's own words when short: the parsed amount drops units it does not know ("3 cloves")
      const typed = lineOf(input.value).replace(/ of$/i, '')
      const amount = typed.split(' ').length <= 4 ? typed : amountLabel(failedResult.quantity, failedResult.unit)
      showMessage(`${escHtml(amount)} of what?<br/> ${TRY_FLOUR}`)
    } else if (phrase && failedResult.quantity != null && failedResult.unit == null && why !== 'unknown-unit' && tryCupOf(phrase) !== TRY_FLOUR) {
      showMessage(`Can't weigh <em>${escHtml(phrase)}</em> by count —<br/> ${tryCupOf(phrase)}`)
    } else if (unknownFood && !failedResult.signals?.matchTier) {
      // Neither reader knows this food. It may still be a misspelt one, so don't claim that the list lacks it.
      // Name it only when the line has an amount: "hello" is not a food.
      showMessage(phrase && failedResult.quantity != null ? `Don't know a weight for<br/> <em>${escHtml(phrase.replace(/^an? /, ''))}</em>` : `Couldn't parse that —<br/> ${TRY_FLOUR}`)
    } else if (why === 'unknown-unit') {
      showMessage(`Can't convert that unit —<br/> try cups, spoons, ounces or grams`)
    } else if (why === 'no-quantity' || why === 'no-unit') {
      showMessage(!phrase ? `Couldn't parse that —<br/> ${TRY_FLOUR}`
        : failedResult.quantity == null ? `How much <em>${escHtml(phrase)}</em>?<br/> ${tryCupOf(phrase)}`
        : `Can't weigh <em>${escHtml(phrase)}</em> by count —<br/> ${tryCupOf(phrase)}`)
    } else if (failedResult.grams != null && why && phrase) {
      // The parser has a guess but declined to show it (unknown or ambiguous ingredient).
      showMessage(`Not sure what <em>${escHtml(phrase)}</em> is`)
    } else if (det?.ingredient && failedResult.quantity != null && failedResult.unit == null) {
      showMessage(`Can't weigh <em>${escHtml(phrase)}</em> by count —<br/> ${tryCupOf(phrase)}`)
    } else if (det?.ingredient && !det.ingredient.gPerMl) {
      showMessage(`Couldn't compute weight —<br/> <em>${escHtml(det.ingredient.name)}</em> has no volume data`)
    } else if (phrase) {
      showMessage(`Couldn't parse <em>${escHtml(phrase)}</em>`)
    } else {
      showMessage(`Couldn't parse that —<br/> ${TRY_FLOUR}`)
    }
  }
}

function displayGrams(grams) {
  const g = Math.round(grams * 10) / 10
  return Number.isInteger(g) ? String(g) : g.toFixed(1)
}

function renderResult(result, source = 'det') {
  const newGrams = Math.round(result.grams * 10) / 10
  const display  = displayGrams(result.grams)

  if (lastGrams !== newGrams) {
    gramNumber.classList.add('flash')
    requestAnimationFrame(() => requestAnimationFrame(() => {
      gramNumber.textContent = display
      gramNumber.classList.remove('flash')
    }))
    lastGrams = newGrams
  }

  ingredientEl.textContent = result.ingredient ?? ''
  renderSource(byName.get(result.ingredient))
  ingredientEl.hidden = parseTokens.hidden = false
  sentence.hidden = readingMenu.hidden = weighedAs.hidden = whichAmount.hidden = true
  gramDisplay.hidden = sourceBadge.hidden = false

  parseTokens.innerHTML = ''
  if (result.quantity != null)        appendChip(parseTokens, result.quantity, 'qty')
  if (result.unit)                    appendChip(parseTokens, result.unit, 'unit')
  if (result.debug?.ingredientPhrase) appendChip(parseTokens, result.debug.ingredientPhrase, 'phrase')

  if (source === 'enc') {
    sourceBadge.innerHTML = `<span class="source-slm">${ICON_SLM}</span>`
    sourceBadge.title = 'Read by the model'
  } else {
    sourceBadge.innerHTML = `<span class="source-det">${ICON_DET}</span>`
    sourceBadge.title = 'Read by the rule-based parser'
  }

  showState('result')
}

function appendChip(container, value, label) {
  const chip = document.createElement('span')
  chip.className = 'token-chip'
  chip.innerHTML = `<span class="token-label">${label}</span>${escHtml(String(value))}`
  container.appendChild(chip)
}

// ─── Debug panel ──────────────────────────────────────────────────────────────
function renderDebugDeterministic(result, rewritten) {
  const d = result.debug ?? {}
  const rows = [
    ['confidence', ((result.confidence ?? 0) * 100).toFixed(0) + '%'],
    ['method',     d.method ?? '—'],
  ]
  if (rewritten) rows.push(['food read from', rewritten])
  if (d.normalized && d.normalized !== result.input) rows.push(['read as', d.normalized])
  // unitMl is per unit; show the volume of the whole amount, and nothing when there is no usable amount.
  if (d.unitMl && result.quantity > 0) rows.push(['volume', (result.quantity * d.unitMl).toFixed(2) + ' mL'])
  if (d.unitMassG && !d.unitMl)  rows.push(['mass unit', d.unitMassG + ' g/unit'])

  debugGrid.innerHTML = rows.map(([k, v]) => `<dt>${k}</dt><dd>${escHtml(v)}</dd>`).join('')

  const candidates = d.topCandidates ?? []
  if (candidates.length > 0) {
    debugCandidates.innerHTML = candidates.slice(0, 5).map(c => {
      const ing = ingredients.find(i => i.name === c.name)
      let gramsLabel = ''
      if (ing && result.quantity !== null) {
        let g = null
        if (d.unitMl && ing.gPerMl)        g = Math.round(result.quantity * d.unitMl * ing.gPerMl * 10) / 10
        else if (d.unitMassG)               g = Math.round(result.quantity * d.unitMassG * 10) / 10
        else if (ing.perItem) {
          const each = gramsEachFor(ing, result.input)
          if (each != null) g = Math.round(result.quantity * each * 10) / 10
        }
        if (g !== null) gramsLabel = `<span class="candidate-grams">${g}g</span>`
      }
      return `<div class="candidate-row">
        <span class="candidate-name">${gramsLabel}${escHtml(c.name)}</span>
        <div class="candidate-bar-wrap"><div class="candidate-bar" style="width:${Math.round(c.score * 100)}%"></div></div>
        <span class="candidate-score">${(c.score * 100).toFixed(0)}%</span>
      </div>`
    }).join('')
    debugCandidates.hidden = false
  } else {
    debugCandidates.hidden = true
  }
}

// Where the weight on screen comes from, whichever reader (or the user) picked the ingredient.
function renderSource(row) {
  debugSource.hidden = !row
  if (!row) return
  // Rows with an evidence file don't come from King Arthur: link the measurements behind them instead.
  const [title, url] = row.evidence
    ? [row.origin === 'override' ? 'Several sources, replacing King Arthur' : `Combined from ${row.sources} sources`,
       `https://github.com/benweissmann/weightconvert/blob/main/data/${row.evidence}`]
    : ['King Arthur source row', 'https://www.kingarthurbaking.com/learn/ingredient-weight-chart']
  debugSource.innerHTML = `
    <p>${escHtml(title)}</p>
    <a href="${escHtml(url)}" target="_blank" rel="noopener">
      ${escHtml(row.volume)} ${escHtml(row.name)} = ${escHtml(String(row.grams))}g
    </a>`
}

function renderModelSection(state, enc, d, asked) {
  if (state === 'pending') {
    debugSlm.innerHTML = '<span class="debug-slm-idle">Model downloading…</span>'
  } else if (state === 'failed') {
    debugSlm.innerHTML = '<span class="debug-slm-error">Model unavailable</span>'
  } else if (enc) {
    const pct = x => `${Math.round(x * 100)}%`
    const gramsStr = enc.grams != null ? `${enc.grams}g` : 'no weight'
    const pick = { enc: 'model', par: 'parser', ask: 'neither' }[d.choice]
    debugSlm.innerHTML = `
      <div class="slm-result">
        <span class="slm-ingredient">${escHtml(enc.ingredient ?? '—')}</span>
        <span class="slm-detail">${enc.quantity ?? '?'} ${escHtml(enc.unit ?? '')} → ${gramsStr}</span>
        <span class="slm-detail">router: ${pick} (model ${pct(d.pEnc)}, parser ${pct(d.pPar)})</span>
        ${asked ? `<span class="slm-detail">did you mean: ${escHtml(asked.kind)}, ${asked.options.length} reading${asked.options.length > 1 ? 's' : ''}</span>` : ''}
        ${d.agrees ? '<span class="slm-detail">same answer as the parser: credited to the parser</span>' : ''}
      </div>`
  } else {
    debugSlm.innerHTML = '<span class="debug-slm-idle">—</span>'
  }
}

// ─── Debounced input ──────────────────────────────────────────────────────────
let debounceTimer
input.addEventListener('input', () => {
  closeMenu()
  clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => runParse(input.value, false), 150)
})

// ─── Speech recognition ───────────────────────────────────────────────────────
let voice = null   // stays null where the browser has no speech recognition
const SR = window.SpeechRecognition || window.webkitSpeechRecognition
if (SR) {
  const basePlaceholder = input.placeholder
  let hintTimer
  function flashHint(text) {
    clearTimeout(hintTimer)
    input.placeholder = text
    hintTimer = setTimeout(() => { input.placeholder = basePlaceholder }, 3000)
  }
  voice = createVoiceInput({
    SR,
    onTranscript: (transcript) => {
      input.value = transcript
      closeMenu()
      runParse(transcript, true)
    },
    onStateChange: (listening) => micBtn.classList.toggle('listening', listening),
    onError: (code) => {
      // The hint lives in the placeholder, so clear any old text to make it visible.
      input.value = ''
      runParse('')
      if (code === 'not-allowed') {
        flashHint('Microphone is blocked in Settings')
      } else if (code === 'service-not-allowed') {
        flashHint('Turn on Siri & Dictation in Settings to use voice')
      } else if (code === 'no-speech') {
        flashHint("Didn't catch that, tap the mic and try again")
      } else {
        flashHint("Voice input didn't work, try again")
      }
    },
  })
  micBtn.addEventListener('click', () => {
    if (voice.listening) voice.stop()
    else voice.start()
  })
} else {
  micBtn.hidden = true
  document.querySelector('.prompt-hint').textContent = 'Type an ingredient'
}

// ─── Clear button ─────────────────────────────────────────────────────────────
// Pressing a button takes the focus off the input, which would close the phone's keyboard and move the bar mid-tap.
clearBtn.addEventListener('mousedown', e => e.preventDefault())
clearBtn.addEventListener('click', () => {
  voice?.abort()                       // or what it hears would fill the line again
  const synth = window.speechSynthesis
  if (synth?.speaking || synth?.pending) synth.cancel()   // only then: see voice.js on iOS
  input.value = ''
  said = dictated = null
  runParse('')
  input.focus()                        // iOS opens the keyboard only from inside the tap itself
})

// ─── Speech synthesis ─────────────────────────────────────────────────────────
const speakable = grams => String(Math.round(grams * 10) / 10)
function speakText(text) {
  if (!window.speechSynthesis) return
  window.speechSynthesis.cancel()
  const utt = new SpeechSynthesisUtterance(text)
  utt.rate = 0.92
  window.speechSynthesis.speak(utt)
}

// ─── Util ─────────────────────────────────────────────────────────────────────
function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
}

// ─── Example chips ────────────────────────────────────────────────────────────
document.querySelectorAll('.example-chip').forEach(btn => {
  btn.addEventListener('click', () => {
    input.value = btn.dataset.value
    input.focus()
    runParse(btn.dataset.value)
  })
})

// ─── Visual viewport tracking ─────────────────────────────────────────────────
// iOS Safari does two things when a text input is focused:
//   1. Scrolls the layout viewport (window.scrollY increases)
//   2. Pans the visual viewport (visualViewport.offsetTop increases)
// body { position: fixed } stops (1). To stop (2) we counteract the pan with
// translateY(offsetTop) and resize the app to visualViewport.height.
const appEl = document.querySelector('.app')
const _vvhBase = window.visualViewport?.height ?? window.innerHeight

function updateViewport() {
  const vv = window.visualViewport
  if (!vv) return
  // Shrink app to keyboard-adjusted visible height
  appEl.style.height = vv.height + 'px'
  // Counteract iOS visual-viewport pan (offsetTop > 0 when page was panned up)
  appEl.style.transform = vv.offsetTop ? `translateY(${vv.offsetTop}px)` : ''
  document.body.classList.toggle('keyboard-open', vv.height < _vvhBase * 0.8)
}

if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', updateViewport)
  window.visualViewport.addEventListener('scroll', updateViewport)
}
updateViewport()


// ─── Init ─────────────────────────────────────────────────────────────────────
showState('empty')
debugPanel.hidden = true
input.focus()
if (MODEL_ENABLED) {
  startModel()   // downloads in the background
} else {
  modelState = 'off'
  slmStatus.hidden = true
  debugSlm.closest('.debug-section').hidden = true
}
