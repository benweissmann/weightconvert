#!/bin/bash
# Hand a trained encoder to CI: push main plus the model files to the short-lived
# branch model-staging/<version>. stage-model.yml turns it into the release
# model-<version> and deletes the branch; the files never land on main.
#   scripts/stage-model.sh models/encoder/ettin32m-v5 ettin32m-v5 [base branch, default main]
set -euo pipefail
dir=$1; version=$2; base=${3:-main}
[[ "$version" =~ ^[a-z0-9][a-z0-9.-]{1,40}$ ]] || { echo "bad version: $version"; exit 1; }
for f in model.onnx tokenizer.json tokenizer_config.json labels.json; do [ -f "$dir/$f" ] || { echo "missing $dir/$f"; exit 1; }; done
tmp=$(mktemp -d)
git fetch -q origin "$base"
git worktree add -q --detach "$tmp" FETCH_HEAD
mkdir -p "$tmp/models/encoder/$version"
cp "$dir"/{model.onnx,tokenizer.json,tokenizer_config.json,labels.json} "$tmp/models/encoder/$version/"
git -C "$tmp" add -f "models/encoder/$version"
git -C "$tmp" commit -q -m "Stage encoder $version for release (branch is deleted by CI)"
git -C "$tmp" push -q origin "HEAD:refs/heads/model-staging/$version"
git worktree remove --force "$tmp"
echo "pushed model-staging/$version; the Stage model release workflow creates model-$version"
