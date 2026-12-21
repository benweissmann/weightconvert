// Learned router (train/router.py): decide whether to show the encoder's answer,
// the parser's answer, or ask "did you mean ...?". The weights live in
// router-model.json and must be refit whenever the parser or the encoder changes.
import model from './router-model.json' with { type: 'json' }
import { gramsEachFor } from './sizes.js'

export function unitTable(units) {
  const byCanonical = {}
  for (const u of Object.values(units.lookup)) byCanonical[u.canonical] ??= u
  return byCanonical
}

// Same rule as scripts/nl/label.mjs gramsFor, plus egg sizes named in `text` (training labels ignore sizes:
// a large egg either way); null when it can't be computed.
export function gramsFor(ingredientRow, quantity, unit, unitsByCanonical, text = '') {
  if (!ingredientRow || quantity == null || Number.isNaN(quantity)) return null
  const round = x => Math.round(x * 100) / 100
  if (unit == null) {
    const each = ingredientRow.perItem ? gramsEachFor(ingredientRow, text) : null
    return each == null ? null : round(quantity * each)
  }
  const u = unitsByCanonical[unit]
  if (!u) return null
  if (u.massG) return round(quantity * u.massG)
  if (u.ml && ingredientRow.gPerMl) return round(quantity * u.ml * ingredientRow.gPerMl)
  return null
}

const logit = p => { const q = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return Math.log(q / (1 - q)) }
const sigmoid = z => 1 / (1 + Math.exp(-z))

// The parser result as the router sees it. `canonicalUnit` maps a unit word to
// its canonical name. The parser shows its answer from this confidence up.
export const PARSER_MIN_CONFIDENCE = 0.15
export function parserView(result, canonicalUnit) {
  return {
    ingredient: result.ingredient ?? null, grams: result.grams ?? null,
    quantity: result.quantity ?? null, unit: result.unit == null ? null : canonicalUnit(result.unit),
    shown: Number.isFinite(result.grams) && (result.confidence ?? 0) >= PARSER_MIN_CONFIDENCE,
    conf: result.confidence ?? 0, steps: (result.debug?.normalizeSteps ?? []).length,
    abstain: result.abstain ?? null, signals: result.signals ?? null,
  }
}

// Evidence the parser reports about its own answer (empty for parsers without signals).
export function signalFeatures(input, par) {
  const s = par.signals ?? {}
  return {
    par_abstain: +(par.abstain != null),
    sig_exact: +(s.matchTier === 'exact'),
    sig_multi_measure: +((s.measures ?? 0) > 1),
    sig_unknown_after: +((s.unknownAfterAmount ?? 0) > 0),
    sig_rivals: +((s.rivals ?? 0) > 0),
    sig_corrected: +!!s.corrected,
    sig_typed_shape: +!!s.typedShape,
    sig_unexplained: Math.min((s.unexplainedBefore ?? 0) + (s.unexplainedAfter ?? 0), 5) / 5,
    comma_decimal: +/[0-9],[0-9]/.test(input),
    sig_shortfix: +String(s.evidence ?? '').endsWith(':shortfix'),
    par_band_mid: +((par.conf ?? 0) >= 0.5 && (par.conf ?? 0) < 0.85),
    par_band_low: +((par.conf ?? 0) >= 0.15 && (par.conf ?? 0) < 0.5),
  }
}

// enc: Encoder.predict() result plus .grams; par: parserView() result
export function featureMap(input, enc, par) {
  const eg = enc.shown ? enc.grams : null
  const pg = par.shown ? par.grams : null
  const sameGrams = eg != null && pg != null && Math.abs(eg - pg) <= 0.05 * Math.max(eg, pg)
  const f = {
    enc_p_ing: enc.p[0], enc_p_unit: enc.p[1], enc_p_qty: enc.p[2], enc_logit_conf: logit(enc.conf),
    enc_shown: +enc.shown, par_shown: +par.shown, par_conf: par.conf,
    par_steps: Math.min(par.steps ?? 0, 5) / 5,
    same_ing: +(enc.ingredient != null && enc.ingredient === par.ingredient),
    same_grams: +sameGrams,
    words: Math.min(input.trim().split(/\s+/).length, 30) / 30,
    has_digit: +/[0-9]/.test(input),
    ...signalFeatures(input, par),
  }
  return f
}

export function features(input, enc, par) {
  const f = featureMap(input, enc, par)
  return model.features.map(k => f[k])
}

// Ingredients the encoder was trained on. Newer database rows are left to the parser.
const known = new Set(model.known_ingredients ?? [])
const encoderKnows = name => !known.size || known.has(name)

const score = (head, x) => sigmoid(head.intercept + head.coef.reduce((s, c, i) => s + c * x[i], 0))

// Returns { choice: 'enc' | 'par' | 'ask', prob, pEnc, pPar }
export function route(input, enc, par) {
  // The router was calibrated against a parser that reports `signals`. With an
  // older parser its probabilities mean nothing, so the parser decides alone.
  if (model.requires_parser_signals && !par.signals) {
    return { choice: par.shown ? 'par' : 'ask', prob: par.conf, pEnc: 0, pPar: par.conf, mismatch: true }
  }
  const x = features(input, enc, par)
  const parserOnlyIngredient = par.shown && par.ingredient && !encoderKnows(par.ingredient)
  const pEnc = enc.shown && enc.grams != null && !parserOnlyIngredient ? score(model.encoder, x) : 0
  const pPar = par.shown && par.grams != null ? score(model.parser, x) : 0
  // the encoder overrides a parser answer only when clearly more likely right
  const margin = par.shown && par.grams != null ? (model.margin ?? 0) : 0
  const [src, prob] = pEnc >= pPar + margin ? ['enc', pEnc] : ['par', pPar]
  return { choice: prob >= model.threshold ? src : 'ask', prob, pEnc, pPar }
}

export const routerThreshold = model.threshold

// The model and the parser say the same thing: same ingredient and the same weight
// as displayed (to 0.1 g). The UI then credits the rule-based parser, since its
// answer comes with a traceable source row.
export function sameAnswer(enc, par) {
  if (!par.shown || !par.ingredient || enc.ingredient !== par.ingredient) return false
  if (!Number.isFinite(enc.grams) || !Number.isFinite(par.grams)) return false
  return Math.round(enc.grams * 10) === Math.round(par.grams * 10)
}

// ─── "Did you mean" ──────────────────────────────────────────────────────────
const MIN_SUGGESTION_P = 0.15

// The model is sure there is no known ingredient here (its top label is "none").
export const notFood = enc => !enc.shown && enc.topIngredients.every(x => x.p < 0.05) && enc.p[0] >= 0.9

// Up to three options: the parser's answer when it is plausible (the router gives
// it at least even odds, or the model also considers that ingredient), then the
// model's likely ingredients at its amount. Unlikely options are left out, so
// nonsense input ("a pinch of love") gets "couldn't parse" instead.
export function suggestions(enc, par, d, byName, unitsByCanonical, text = '') {
  const out = []
  const add = (o) => { if (o.grams != null && !out.some(x => x.ingredient === o.ingredient)) out.push(o) }
  const modelAgrees = enc.topIngredients.some(x => x.label === par.ingredient && x.p >= 0.05)
  if (par.shown && par.ingredient && !notFood(enc) && (d.pPar >= 0.5 || modelAgrees)) add({ ...par })
  if (enc.quantity != null) {
    for (const { label, p } of enc.topIngredients) {
      if (p < MIN_SUGGESTION_P) continue
      add({ ingredient: label, quantity: enc.quantity, unit: enc.unit,
            grams: gramsFor(byName.get(label), enc.quantity, enc.unit, unitsByCanonical, text) })
    }
  }
  return out.slice(0, 3)
}
