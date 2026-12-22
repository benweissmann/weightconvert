# WeightConvert

Converts ingredient quantities to grams, typed or spoken. A fast rule-based parser and an in-browser fine-tuned encoder (ettin-32m, 45 MB, ONNX on WASM) both read the input; a learned router picks one, or neither. When a word is ambiguous ("kosher salt") or very likely a slip ("shugar"), the app shows the likeliest weight and underlines the unsure word; tapping it lists the other readings (`src/suggest.js`).

Weight data sourced from: https://www.kingarthurbaking.com/learn/ingredient-weight-chart

## Setup

```bash
pnpm install      # JS dependencies
uv sync           # Python dependencies (fine-tuning only)
```

Requires Node ≥ 26, pnpm ≥ 11, Python ≥ 3.11.

## Development

```bash
pnpm dev          # Vite dev server at http://localhost:5173
```

The files in `data/` are built into the bundle; model files are served from `models/` at `/model/`. The encoder lives in `models/encoder/<version>/` (`model.onnx`, `tokenizer.json`, `tokenizer_config.json`, `labels.json`); the version is set in `src/config.js`. Without it the app runs on the parser alone.

## Data pipeline

| Step | Command | Output | Docs |
|---|---|---|---|
| Scrape King Arthur | `pnpm run build:scrape` | `data/ingredients.json` | [SCRAPING.md](docs/SCRAPING.md) |
| Build units table | `pnpm run build:units` | `data/units.json` | [SCRAPING.md](docs/SCRAPING.md) |
| Generate aliases | `pnpm run build:aliases` | `data/aliases.json` | [GEN_ALIASES.md](docs/GEN_ALIASES.md) |
| Generate training data | `node scripts/gen-training-programmatic.js` | `data/training.jsonl`, `data/eval.jsonl` | [TRAINING_DATA.md](docs/TRAINING_DATA.md) |
| Generate hard examples | `node scripts/gen-training-hard.js` | appended to training/eval | [TRAINING_DATA.md](docs/TRAINING_DATA.md) |

Run `pnpm eval` to score the deterministic parser against `data/eval.jsonl`. `pnpm test` runs the parser fixture tests (`tests/parser-fixtures.mjs`, hand-written cases plus a round-trip over every alias; exits non-zero on failure) and then that eval. The original start-anchored parser is kept under `scripts/legacy/` for comparison only.

## Natural-language data, model and router

| Step | Command | Output |
|---|---|---|
| Synthetic voice-style data | `scripts/nl/` (see `scripts/nl/prompts/`) | `data/nl/full/` |
| Assemble splits | `node scripts/nl/assemble.mjs` | `data/nl/{train,calib,test}-synth.jsonl` |
| Train on a GPU (AWS) | see [infra/RUNBOOK.md](infra/RUNBOOK.md) | `train/runs/<run>/` |
| Shrink for the browser | `python train/shrink_onnx.py model.onnx model.small.onnx` | int8 embeddings + fp16 weights |
| Ambiguous food words | `node scripts/build-ambiguous.mjs` | `data/ambiguous.json` |
| Score "did you mean" | `node scripts/nl/dym-eval.mjs data/dym/dev.jsonl <model dir>` | see `data/dym/README.md` |
| Fit the correction weights | `python3 scripts/nl/dym-fit.py ...` | `src/suggest-model.json` |
| Fit the router | `python train/router.py ...` | `src/router-model.json` |
| Score the whole app | `node scripts/nl/app-preds.mjs <labels> <model dir>` then `npm run eval:nl -- <labels> --preds ...` | |

`data/nl/test-synth.jsonl` (voice-style) and `data/eval.jsonl` (typed) are held out: never tune on them. Refit the router whenever the parser or the encoder changes.

The older SmolLM2 pipeline (`finetune/`, [FINETUNE.md](docs/FINETUNE.md)) is no longer used by the app.

## Deployment

Push to `main` → GitHub Actions builds and deploys to [convert.fuzzy.codes](https://convert.fuzzy.codes).

The ingredient data is built into the site; model files are served from S3.

See [DEPLOY.md](docs/DEPLOY.md) for:
- GitHub repo and Pages configuration
- S3 CORS policy
- Uploading updated model files
- Deploying a new model version (upload the encoder folder to `<VITE_MODEL_BASE_URL>/encoder/<version>/`)
