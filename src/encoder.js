// Runs the fine-tuned encoder (train/train_encoder.py) on one utterance.
// Environment-agnostic: pass in an onnxruntime module (onnxruntime-web in the
// browser, onnxruntime-node in tests) so both run exactly the same code.

const NONE = '__none__'
const COUNT = '__count__'

function softmax(arr) {
  let max = -Infinity
  for (const v of arr) if (v > max) max = v
  let sum = 0
  const out = new Float64Array(arr.length)
  for (let i = 0; i < arr.length; i++) { out[i] = Math.exp(arr[i] - max); sum += out[i] }
  for (let i = 0; i < arr.length; i++) out[i] /= sum
  return out
}

function argmax(p) {
  let best = 0
  for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i
  return best
}

function topK(p, labels, k) {
  return [...p.keys()].sort((a, b) => p[b] - p[a]).slice(0, k).map(i => ({ label: labels[i], p: p[i] }))
}

// The model reads lowercased text, which would merge "T" (tablespoon) and "t"
// (teaspoon). Spell those out first. Must match prep_text in train/common.py.
export function prepText(text) {
  return text
    .replace(/(?<![A-Za-z'’])T\.?(?![A-Za-z])/g, 'tbsp')
    .replace(/(?<![A-Za-z'’])t\.?(?![A-Za-z])/g, 'tsp')
}

export class Encoder {
  constructor(ort, session, tokenizer, labels) {
    this.ort = ort
    this.session = session
    this.tokenizer = tokenizer
    this.labels = labels
  }

  async predict(text, k = 4) {
    const { labels, ort } = this
    const prepped = prepText(text)
    const enc = this.tokenizer.encode(labels.lowercase ? prepped.toLowerCase() : prepped)
    let ids = enc.ids
    if (ids.length > labels.max_len) ids = [...ids.slice(0, labels.max_len - 1), ids[ids.length - 1]]
    const n = ids.length
    const feeds = {
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]),
    }
    const out = await this.session.run(feeds)
    const pi = softmax(out.ingredient.data), pu = softmax(out.unit.data), pq = softmax(out.quantity.data)
    const ii = argmax(pi), iu = argmax(pu), iq = argmax(pq)
    const ing = labels.ingredient[ii], unit = labels.unit[iu], q = labels.quantity[iq]
    const shown = ing !== NONE && unit !== NONE && q !== NONE
    const p = [pi[ii], pu[iu], pq[iq]]
    return {
      ingredient: shown ? ing : null,
      quantity: shown ? Number(q) : null,
      unit: !shown || unit === COUNT ? null : unit,
      shown,
      // the amount on its own, for when only the ingredient is in doubt
      rawQuantity: q === NONE ? null : Number(q),
      rawUnit: unit === NONE || unit === COUNT ? null : unit,
      p,
      conf: Math.exp(p.reduce((s, x) => s + Math.log(Math.max(x, 1e-9)), 0) / 3),
      // alternatives for "did you mean"
      topIngredients: topK(pi, labels.ingredient, k).filter(x => x.label !== NONE),
    }
  }
}
