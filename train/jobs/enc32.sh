#!/bin/bash
# Retrain the chosen encoder (ettin-32m) on voice + typed data, and shrink its ONNX export.
set -u
cd "$(dirname "$0")/../.."
mkdir -p train/runs
pip freeze > train/runs/pip-freeze.txt
python3 train/train_encoder.py --model jhu-clsp/ettin-encoder-32m --out train/runs/enc-ettin-32m > train/runs/enc-ettin-32m.log 2>&1
echo "train exit=$?"; tail -2 train/runs/enc-ettin-32m.log
python3 train/shrink_onnx.py train/runs/enc-ettin-32m/model.onnx train/runs/enc-ettin-32m/model.small.onnx && ls -la train/runs/enc-ettin-32m
