#!/bin/bash
# Full bake-off on one L4 GPU. Each candidate runs on its own; one failing does not stop the rest.
# Writes train/runs/<name>/{summary.json,preds-calib.jsonl,preds-test.jsonl,...}.
set -u
cd "$(dirname "$0")/../.."
mkdir -p train/runs
pip freeze > train/runs/pip-freeze.txt
run() {  # run <name> <script> <args...>
  local name=$1; shift
  echo "=== $name $(date -u +%H:%M:%S)"
  python3 train/"$@" --out train/runs/"$name" > train/runs/"$name".log 2>&1
  echo "=== $name exit=$? $(date -u +%H:%M:%S)"
  tail -2 train/runs/"$name".log
}
# Encoders (<100 MB after int8)
run enc-ettin-32m   train_encoder.py --model jhu-clsp/ettin-encoder-32m
run enc-minilm-l12  train_encoder.py --model microsoft/MiniLM-L12-H384-uncased
run enc-ettin-68m   train_encoder.py --model jhu-clsp/ettin-encoder-68m
# Small generative models
run lm-smollm2-135m train_lm.py --model HuggingFaceTB/SmolLM2-135M-Instruct
run lm-gemma3-270m  train_lm.py --model unsloth/gemma-3-270m-it --lr 5e-5
# ~250 MB comparison (report only)
run lm-smollm2-360m train_lm.py --model HuggingFaceTB/SmolLM2-360M-Instruct --lr 5e-5
echo "=== done $(date -u +%H:%M:%S)"
