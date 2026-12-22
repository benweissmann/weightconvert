# WeightConvert

Static web app: an ingredient amount in, grams out. README.md says what it does and credits the data sources. This file is for working on it.

## Commands

`package.json` asks for Node ≥ 26 and pnpm ≥ 11; the deploy workflow builds on Node 24. Python is only needed for training (`train/requirements.txt`) and `research/`.

```bash
pnpm install
pnpm dev                 # http://localhost:5173, parser only
pnpm test                # all test scripts, then the typed eval
pnpm eval                # parser on data/eval.jsonl (typed lines)
pnpm eval:nl <labels>    # parser on any labelled JSONL, or a predictions file with --preds
pnpm build
```

The model is off in local builds. To turn it on, put its files in `models/encoder/<version>/` (docs/MODEL.md) and open `/?model=1`.

## Map

| Path | What it is |
|---|---|
| `src/extract.js` | Finds the amount and the ingredient mention in a line |
| `src/pipeline-a.js` | The parser: resolves names, computes grams, sets a confidence |
| `src/encoder.js`, `src/worker-enc.js` | Runs the neural model in a worker |
| `src/router.js`, `src/router-model.json` | Picks the parser's answer, the model's or neither |
| `src/suggest.js` | "Did you mean": ambiguous words and likely slips |
| `src/amounts.js` | Amounts with more than one reading: "11/2 cups", "2 8 oz" |
| `src/sizes.js` | Egg sizes |
| `src/voice.js` | Speech input, with iOS Safari workarounds |
| `data/` | Runtime tables, training lines and test lines |
| `research/` | How the non-King Arthur weights were derived |
| `train/`, `infra/` | Model training, and the AWS scripts for it |

## Rules

- **Held-out data.** Never tune on or train on `data/eval.jsonl`, `data/nl/test-synth.jsonl`, `data/nl/free/test-free.jsonl` or `data/dym/test.jsonl`. Score them; don't read the rows to find fixes. `scripts/gen-training-programmatic.js` and `gen-training-hard.js` overwrite `data/eval.jsonl`.
- **Refit the router** whenever the parser or the encoder changes (docs/MODEL.md).
- **Sources.** Every row in `data/ingredients.json` has an `origin`. Anything not from King Arthur needs an evidence file, and new sources go in the README table.
- **`pnpm build:scrape` overwrites `data/ingredients.json`** and drops the 45 added ingredients and the override. See docs/DATA.md first.
- Some code is mirrored between JS and Python: `prepText`/`prep_text`, and the router features. `tests/router-parity.test.mjs` checks the features.

## More

- [docs/DATA.md](docs/DATA.md): ingredients, units, aliases
- [docs/MODEL.md](docs/MODEL.md): training data, training, the router
- [docs/DEPLOY.md](docs/DEPLOY.md): hosting, repository settings
- [infra/MODEL-DEPLOY.md](infra/MODEL-DEPLOY.md): publishing a model
- [infra/RUNBOOK.md](infra/RUNBOOK.md): GPU training on AWS
- [research/README.md](research/README.md): rebuilding the combined weights
- [data/dym/README.md](data/dym/README.md): "did you mean" test lines
