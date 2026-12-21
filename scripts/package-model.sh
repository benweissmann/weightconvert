#!/bin/bash
# Package an encoder folder as a GitHub release asset.
#   scripts/package-model.sh models/encoder/ettin32m-v4 ettin32m-v4
# Writes encoder-<version>.tar.gz and encoder-<version>.sha256 to the current folder.
set -euo pipefail
dir=$1; version=$2
for f in model.onnx tokenizer.json tokenizer_config.json labels.json; do [ -f "$dir/$f" ] || { echo "missing $dir/$f"; exit 1; }; done
tar -czf "encoder-$version.tar.gz" -C "$dir" model.onnx tokenizer.json tokenizer_config.json labels.json
sha256sum "encoder-$version.tar.gz" > "encoder-$version.sha256"
cat "encoder-$version.sha256"
