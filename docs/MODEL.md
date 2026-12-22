# Model and router

The encoder is `jhu-clsp/ettin-encoder-32m` with three classification heads: ingredient, unit and amount. An amount or ingredient outside its lists is left to the parser. It ships as a 45 MB ONNX file and runs on the CPU through WASM.

Ettin 32M was chosen in a comparison on `test-synth` in December 2026: 95.6% of weights right, against 93.6% for Ettin 68M, 95.8% for Gemma 3 270M (about 150 MB), 88.9% for SmolLM2 135M and 87.6% for SmolLM2 360M. Gemma's tiny lead wasn't worth three times the download. Those scores are for the unshrunk models, on an earlier and smaller `test-synth`, so don't compare new results with them.

## Training lines

All synthetic. `node scripts/nl/assemble.mjs` builds `data/nl/{train,calib,test}-synth.jsonl` from three sets:

| Set | Made by | Files |
|---|---|---|
| Typed | `scripts/gen-training-programmatic.js`, then `gen-training-hard.js` (Claude Haiku rewrites some lines to be harder) | `data/training.jsonl`, `data/eval.jsonl` |
| Voice-style | `scripts/nl/scenarios.mjs` fixes the label, Claude Opus or Fable writes the line, another pass labels it blind, `merge.mjs` keeps lines where both agree | `data/nl/pilot`, `data/nl/full` |
| Free-form | `scripts/nl/free-briefs.mjs` writes briefs, one model writes lines with labels, the other labels them blind, `merge-free.mjs` keeps agreements | `data/nl/free` |

The prompts are in `scripts/nl/prompts/`. Grams are always computed from `data/ingredients.json`, never by a language model.

- `train-synth` trains the encoder and `calib-synth` fits the router.
- `test-synth`, `data/nl/free/test-free.jsonl` and `data/eval.jsonl` are held out.
- All these sets are synthetic and share generators with the training lines, so high scores on them overstate accuracy on real input.
- `data/nl/dev-voice.jsonl` is a small hand-written set for development.

## Train

`bash train/jobs/enc32.sh` trains the encoder on a GPU, exports it to ONNX and shrinks it with `train/shrink_onnx.py` (int8 embeddings, fp16 weights). [infra/RUNBOOK.md](../infra/RUNBOOK.md) runs it on AWS. Full int8 quantization costs 2 to 3 points of accuracy, so don't use it.

To try the result locally, copy these into `models/encoder/<version>/`:

| From the run | As |
|---|---|
| `model.small.onnx` | `model.onnx` |
| `tokenizer/tokenizer.json`, `tokenizer/tokenizer_config.json` | same names |
| `labels.json` | `labels.json` |

Then set `ENCODER_VERSION` in `src/config.js`, refit the router, and publish with [infra/MODEL-DEPLOY.md](../infra/MODEL-DEPLOY.md).

## Router

Two small logistic models estimate how likely the encoder and the parser are each to be right. The router shows the likelier answer if it clears a threshold.

```bash
SIGNALS=1 train/refit-router.sh src/pipeline-a.js <encoder run dir>
```

This rewrites `src/router-model.json`, `train/router-report-v4.json` and the fixture for `tests/router-parity.test.mjs`. The run dir needs `labels.json`, `tokenizer/` and `model.small.onnx`.

It also needs `numpy` and `scikit-learn`, which `train/requirements.txt` leaves out because the GPU job doesn't use them.

The threshold is chosen on calibration data so that, on that data, the app shows fewer wrong answers than the parser alone.

## Score the whole app

```bash
node scripts/nl/app-preds.mjs <labels.jsonl> <model dir> > preds.jsonl
pnpm eval:nl <labels.jsonl> --preds preds.jsonl
```

## "Did you mean"

It asks about ingredients only, not amounts. `data/ambiguous.json` lists words with more than one reading, built by `scripts/build-ambiguous.mjs`. Corrections use a small logistic model, `src/suggest-model.json`, fitted by `scripts/nl/dym-fit.py`. [data/dym/README.md](../data/dym/README.md) covers its test lines.
