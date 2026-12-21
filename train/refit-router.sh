#!/bin/bash
# Refit src/router-model.json against a parser, on calibration data only.
#   [SIGNALS=1] train/refit-router.sh <pipeline-a.js> <encoder run dir> [python]
# Run it with and without SIGNALS=1 and keep the one with more calib right answers.
# The encoder run dir holds labels.json, tokenizer/ and model.small.onnx.
set -euo pipefail
cd "$(dirname "$0")/.."
P=$1; M=$2; PY=${3:-python3}; T=$(mktemp -d)
for s in calib test eval data/nl/free/test-free.jsonl; do
  n=$(basename "$s" .jsonl)
  $PY train/score_onnx.py --run "$M" --onnx "$M/model.small.onnx" --split "$s" --out "$T/enc-$n.jsonl" >/dev/null
done
for s in calib test; do node scripts/nl/parser-preds.mjs "data/nl/$s-synth.jsonl" --pipeline "$P" > "$T/par-$s.jsonl"; done
node scripts/nl/parser-preds.mjs data/eval.jsonl --pipeline "$P" > "$T/par-eval.jsonl"
node scripts/nl/parser-preds.mjs data/nl/free/test-free.jsonl --pipeline "$P" > "$T/par-free.jsonl"
$PY train/router.py --labels "$M/labels.json" --enc-calib "$T/enc-calib.jsonl" --enc-test "$T/enc-test.jsonl" \
  --parser-calib "$T/par-calib.jsonl" --parser-test "$T/par-test.jsonl" --typed-enc "$T/enc-eval.jsonl" --typed-parser "$T/par-eval.jsonl" \
  --extra "free=data/nl/free/test-free.jsonl,$T/enc-test-free.jsonl,$T/par-free.jsonl" --safety 0.9 ${SIGNALS:+--signals} \
  --out src/router-model.json --report train/router-report-v4.json 2>/dev/null >/dev/null
(cd train && $PY router_fixture.py --labels ../data/nl/free/test-free.jsonl --enc "$T/enc-test-free.jsonl" --parser "$T/par-free.jsonl" >/dev/null 2>&1)
echo "preds in $T"
python3 -c "import json;r=json.load(open('train/router-report-v4.json'));c=r['calib_cv'];print('threshold',r['threshold'],'margin',r['margin'],'calib right',c['in_db_answered_right'],'wrong',c['wrong_shown_rate'],'ask',c['parser_right_now_ask_rate'])"
