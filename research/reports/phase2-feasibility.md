# Phase 2 feasibility gate: result (2026-12-20)

**Gate: at least 95% of accepted held-out King Arthur items within ±5%. Result: failed.** The best acceptance setting reached 80% on 5 items; no setting reached 95% on any useful number of items.

## What was built
- Foundation: King Arthur chart re-scraped (sha256 3ab6522f…), matches data/ingredients.json except one new row (Baker's Reserve Bread Flour) and duplicate instant-yeast rows. Locked test set sealed in split.json (45 items, sha256 b269e7d2…), never scored.
- Sources: USDA FDC SR Legacy, FNDDS, Foundation (portions), USDA Branded + Open Food Facts labels (~230k servings), Canadian Nutrient File, AUSNUT 2023 measures, FAO/INFOODS density v2, USDA AMS egg standard, 19 manufacturer sources, 25 test-kitchen/extension sites. Raw pages in project files `ingredient-db/archive/`; bulk dumps recorded by URL + sha256.
- Catalog: 632 canonical entries (319 KA-linked, ~200 new volume, 103 count), label rules for 228.
- Copy detection: CNF reproduces USDA on 86% of overlapping values (treated as USDA); Instacart, gowintools, Land O'Lakes, taste-za, Quaker reproduce KA on ≥50% (excluded as KA copies).

## Why it failed
Out-of-fold (5-fold, KA item never predicts itself), bias-corrected consensus vs KA, 182 dev items:

| subset | n | within ±5% | ±10% | ±15% | ±20% |
|---|---|---|---|---|---|
| all | 182 | 35% | 60% | 75% | 86% |
| ≥3 independent origins | 65 | 40% | 66% | 80% | 95% |
| ≥3 origins, sources agree, tight interval | 24 | 50% | 75% | 88% | 96% |

The public sources do not agree with each other much better than they agree with KA. Leave-one-origin-out among non-KA sources (each origin predicted from the median of the others):

| group | within ±5% | within ±10% |
|---|---|---|
| liquids, syrups, dairy, fats, pastes | 71% | 87% |
| flours | 33% | 58% |
| sugars | 41% | 71% |
| nuts, seeds, chocolate, dried fruit, cheese | 24% | 41% |
| grains, cereals | 24% | 55% |
| spices, leaveners, salt | 39% | 59% |

So a cup of a dry ingredient varies about ±10% between kitchens and datasets; that spread is in the sources, not in the method, and no amount of voting can certify ±5% at 99%.

Two more findings:
- KA uses 227 g (8 oz) per cup for milk, water, cream, buttermilk and yogurt, and 198 g for vegetable oil; physical densities (USDA, labels, FAO) are about 4–9% higher. This is the doc's open question on KA's scale for liquids.
- Some KA values differ strongly from every other source (e.g. barley flour 85 g/cup vs 148 g in USDA, CNF and FAO; coconut sugar, dry whole milk, nuts). Under the override rule these would be candidates for Fuzzy's review.
