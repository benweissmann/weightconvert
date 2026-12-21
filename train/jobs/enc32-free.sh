#!/bin/bash
# Retrain ettin-32m with the free-form round added: once as is, once with the
# free-form rows repeated twice. Shrink both ONNX exports.
set -u
cd "$(dirname "$0")/../.."
mkdir -p train/runs
pip freeze > train/runs/pip-freeze.txt
for rep in 1 2; do
  out=train/runs/enc-ettin-32m-r$rep
  python3 train/train_encoder.py --model jhu-clsp/ettin-encoder-32m --repeat-free $rep --out $out > $out.log 2>&1
  echo "train r$rep exit=$?"; tail -1 $out.log
  python3 train/shrink_onnx.py $out/model.onnx $out/model.small.onnx && ls -la $out
done
