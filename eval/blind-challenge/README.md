# Blind challenge set

876 ingredient lines with gold labels, written to test whether the parser and
model generalize beyond the style of our own synthetic data (`data/nl/`).
Frozen 2026-12-21. Do not tune on it.

Row format: `{input, quantity, unit, ingredient, grams, tags, source}`.
`ingredient` is an exact name from `data/ingredients.json` or
`data/count-units.json`, or `null` when the food is not in either database
(95 rows, 10.8%); those rows have `grams: null` and the correct app
behavior is to abstain.

## How it was built (blind)

- The writers and I did not read `scripts/nl/`, `data/nl/`, `train/`,
  `src/pipeline-a.js`, `src/main.js`, or any prompt or PR discussion. Only the
  ingredient and count-unit names were shared (see `WRITER-BRIEF.md`).
- Writers produced the input text plus a structured label (ingredient name and
  amount parts). They never computed grams.
- `build.py` computes gold grams from `data/ingredients.json` and
  `data/count-units.json` on main (4884f3a). Compound amounts are summed and
  folded into the first unit. Running `python3 eval/blind-challenge/build.py out.jsonl`
  reproduces `blind-challenge.jsonl` byte for byte.
- Labelling rules: self-corrections take the final amount; ranges take the
  midpoint; hedges (scant, heaping) take the nominal amount; when a line states
  both a volume and a weight, the stated weight is gold; `oz` means weight.

| source | rows | writer | style |
|---|---|---|---|
| b1-vintage | 125 | Sonnet 5.5 | 1890s-1960s cookbooks and recipe cards |
| b2-blog | 130 | Fable 5.2 | modern blogs, dual units, plugin artifacts |
| b3-metric | 129 | Opus 5.5 | UK/AU/EU metric lines, UK food names |
| b4-asr | 130 | Haiku 5.5 | speech transcripts, homophones, ingredient-first |
| b5-correct | 127 | Opus 5.5 | self-corrections, questions, conversational |
| b6-shorthand | 130 | Sonnet 5.5 | phone shorthand, typos, unicode fractions, ranges |
| b7-mine | 105 | Opus 5.5 (thread lead) | mixed hard cases, near-miss nulls, count items |

Tags were added by each writer and are not applied consistently across sources
(for example, ranges and typos are undertagged); use `source` for breakdowns.

## Audit

A fresh Opus subagent re-derived 150 random rows from the two database files:
0 wrong, 1 ambiguous (dropped), 1 minor (`audit-findings.jsonl`). 13 lines were
dropped earlier by the lead for ambiguity (`dropped-inputs.txt`).
Known data note: the Water entry is 0.9595 g/ml, so water gold is ~4% below
physical water.
