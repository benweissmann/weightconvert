// Base URL for data files (ingredients.json, units.json, aliases.json).
// Set VITE_DATA_BASE_URL in .env.production.local to point at S3.
// Leave empty to serve from same origin (Vite dev server or dist/data/).
export const DATA_BASE_URL = (import.meta.env.VITE_DATA_BASE_URL ?? '').replace(/\/$/, '')

// Encoder model files live under <model base>/encoder/<version>/. The version is
// part of the URL, so a new model never collides with a cached old one.
// VITE_MODEL_BASE_URL is empty in dev and for same-origin builds (served from /model).
export const ENCODER_VERSION = 'ettin32m-v4'

// Production builds turn the model on (VITE_MODEL_ENABLED=true from the deploy workflow;
// set the repository variable VITE_MODEL_ENABLED=false to switch it off). Local builds
// leave it off unless VITE_MODEL_ENABLED=true or the page has ?model=1.
export const MODEL_ENABLED = import.meta.env.VITE_MODEL_ENABLED === 'true'
  || new URLSearchParams(globalThis.location?.search ?? '').get('model') === '1'
const MODEL_BASE = (import.meta.env.VITE_MODEL_BASE_URL ?? '').replace(/\/$/, '')
  || `${globalThis.location?.origin ?? ''}/model`
export const ENCODER_URL = `${MODEL_BASE}/encoder/${ENCODER_VERSION}/`

export async function fetchData() {
  const [ingredients, units, aliases] = await Promise.all([
    fetch(`${DATA_BASE_URL}/data/ingredients.json`).then(r => r.json()),
    fetch(`${DATA_BASE_URL}/data/units.json`).then(r => r.json()),
    fetch(`${DATA_BASE_URL}/data/aliases.json`).then(r => r.json()),
  ])
  return { ingredients, units, aliases }
}
