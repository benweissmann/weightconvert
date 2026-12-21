/**
 * Encoder worker: downloads the fine-tuned ettin-32m parser (about 45 MB, cached
 * after the first visit) and runs it with onnxruntime-web on the CPU (WASM), so
 * it works on any modern browser without WebGPU.
 *
 *   → { type: 'load' }
 *   ← { type: 'load:progress', progress: 0..1 } | { type: 'load:done' } | { type: 'load:error', error }
 *   → { type: 'parse', id, input }
 *   ← { type: 'parse:result', id, result } | { type: 'parse:error', id, error }
 */
import * as ort from 'onnxruntime-web/wasm'
import { Tokenizer } from '@huggingface/tokenizers'
import { Encoder } from './encoder.js'
import { ENCODER_URL, ENCODER_VERSION } from './config.js'

const CACHE = `wc-encoder-${ENCODER_VERSION}`
let encoder = null

async function cachedFetch(url, onProgress) {
  let cache = null
  try { cache = await caches.open(CACHE) } catch { /* Cache API unavailable (e.g. private mode) */ }
  const hit = cache && await cache.match(url)
  if (hit) { onProgress?.(1); return hit }
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const total = Number(res.headers.get('content-length')) || 0
  let body = res
  if (onProgress && total && res.body) {
    let seen = 0
    const reader = res.body.getReader()
    const chunks = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      seen += value.length
      onProgress(seen / total)
    }
    body = new Response(new Blob(chunks), { headers: res.headers })
  }
  if (cache) {
    // Storage can be full (Safari, low-space phones): still use what we downloaded.
    try { await cache.put(url, body.clone()) } catch (e) { console.warn('[model] not cached:', e?.name ?? e) }
  }
  return body
}

async function dropOldCaches() {
  try {
    for (const k of await caches.keys()) {
      // older encoder versions, and the web-llm model this replaced
      if ((k.startsWith('wc-encoder-') && k !== CACHE) || k.startsWith('webllm')) await caches.delete(k)
    }
  } catch { /* ignore */ }
}

async function load() {
  ort.env.wasm.numThreads = 1  // multi-threading needs cross-origin isolation, which GitHub Pages lacks
  const json = async f => (await cachedFetch(ENCODER_URL + f)).json()
  const [tokJson, tokConfig, labels] = await Promise.all([json('tokenizer.json'), json('tokenizer_config.json'), json('labels.json')])
  const model = await (await cachedFetch(ENCODER_URL + 'model.onnx', p => self.postMessage({ type: 'load:progress', progress: p }))).arrayBuffer()
  const session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  encoder = new Encoder(ort, session, new Tokenizer(tokJson, tokConfig), labels)
  await encoder.predict('1 cup flour')  // warm up
  self.postMessage({ type: 'load:done' })
  dropOldCaches()
}

self.addEventListener('message', async ({ data: msg }) => {
  try {
    if (msg.type === 'load') await load()
    else if (msg.type === 'parse') {
      if (!encoder) throw new Error('model not loaded')
      self.postMessage({ type: 'parse:result', id: msg.id, result: await encoder.predict(msg.input) })
    }
  } catch (err) {
    self.postMessage({ type: msg.type === 'load' ? 'load:error' : 'parse:error', id: msg.id, error: String(err?.message ?? err) })
  }
})
