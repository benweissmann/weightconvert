#!/bin/bash
# Quick check that the instance, downloads and GPU work (~10 minutes).
set -u
cd "$(dirname "$0")/../.."
mkdir -p train/runs
python3 -c "import torch; print('cuda', torch.cuda.is_available(), torch.cuda.get_device_name(0))" | tee train/runs/smoke.txt
python3 train/train_encoder.py --model jhu-clsp/ettin-encoder-32m --epochs 1 --limit 1000 --out train/runs/smoke-enc 2>&1 | tail -3
python3 train/train_lm.py --model HuggingFaceTB/SmolLM2-135M-Instruct --epochs 1 --limit 500 --out train/runs/smoke-lm 2>&1 | tail -3
