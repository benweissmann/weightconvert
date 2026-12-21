# Scores on the blind challenge set (2026-12-21)

Scored with `npm run eval:nl -- eval/blind-challenge/blind-challenge.jsonl --preds <file>`
after the set was frozen (commit 9535d84). Predictions are in `preds/`.
"Abstain" is the share of all 876 rows with no shown answer; "out-of-db abstain"
is the share of the 95 null rows correctly given no answer.

| System | grams ±5% | wrong answer shown | abstain (all) | abstain on in-db | out-of-db abstain |
|---|---|---|---|---|---|
| main parser (4884f3a) | 42.2% | 13.0% | 49.4% | 50.2% | 43.2% |
| PR 1 parser + normalizer (a182abb7) | 47.7% | 12.6% | 43.9% | 44.6% | 38.9% |
| PR 1 app: parser + ettin32m-v2 + router | 69.6% | 8.3% | 30.1% | 24.7% | 74.7% |
| PR 4 parser alone (aefe18ce) | **81.5%** | **6.4%** | 20.0% | 13.6% | 72.6% |
| PR 4 parser + ettin32m-v2 + router | 80.7% | 9.5% | 17.7% | 11.0% | 72.6% |

For comparison, PR 4 reported 98.6% grams and 0.8% confidently wrong on `test-synth`.

## grams ±5% / wrong shown, by source

| System | vintage | blog | metric/UK | ASR | corrections | shorthand | mixed (b7) |
|---|---|---|---|---|---|---|---|
| main parser | 48.8/13.6 | 43.8/27.7 | 73.6/10.1 | 15.4/1.5 | 12.6/8.7 | 64.6/7.7 | 35.2/23.8 |
| PR 1 app | 74.4/4.0 | 43.8/20.0 | 72.1/5.4 | 86.2/2.3 | 79.5/7.9 | 75.4/6.9 | 53.3/12.4 |
| PR 4 parser | 84.8/3.2 | 71.5/13.8 | 75.2/6.2 | 93.1/3.8 | 86.6/6.3 | 82.3/2.3 | 76.2/9.5 |
| PR 4 + model + router | 85.6/4.8 | 71.5/18.5 | 79.1/7.8 | 93.1/5.4 | 85.8/7.1 | 76.2/9.2 | 72.4/14.3 |

## Where PR 4's parser goes wrong (shown answers)

- Near-miss foods not in the database get matched to a neighbor: ground cinnamon -> Cinnamon-Sugar,
  ground ginger -> fresh ginger, cream of tartar -> Cream, frozen peas -> Pears, vegetable stock ->
  Vegetable oil, crushed red pepper -> Bell peppers, golden syrup/treacle -> Honey/Molasses,
  apple juice -> concentrate, peanut butter chips -> Peanut butter. 26 of 95 out-of-db rows get a shown answer.
- Package multipliers dropped: "two 14 ounce cans" -> 14 oz, "2 x 250g packs" -> 250 g, "two of those cans" -> 2 oz.
- Number forms: "0,5 l" -> 5 L, "point seven five cups" -> 5 cups, "too and a half" -> 0.5, "a cup in a half" -> 1.
- Dual units: the parser reads the volume, not the stated weight. 18 of 66 dual-unit rows have a stated
  weight more than 5% from the database's volume weight, so they count as wrong under this set's rule
  (the stated weight is gold). That rule is a judgement call worth up to ~2 points overall.
