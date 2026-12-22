# Data tables

The app loads `ingredients.json`, `units.json` and `aliases.json` from `data/`. `count-units.json` is bundled into the build.

## ingredients.json

One row per ingredient:

```json
{ "name": "All-Purpose Flour", "volume": "1 cup", "volumeMl": 236.588, "grams": 120, "gPerMl": 0.5072, "origin": "king-arthur" }
```

- `gPerMl` converts any volume. It is null for the four rows sold by the piece, which have `perItem` and `gramsEach`.
- `origin` is `king-arthur` (322 rows), `consensus` (45) or `override` (1).
- `consensus` and `override` rows have `evidence`, a path under `data/` to the measurements behind them. Override rows keep the original as `kaGrams` and `kaGPerMl`, and are listed in [OVERRIDES.md](../data/OVERRIDES.md).

**King Arthur rows.** `pnpm build:scrape` (`scripts/scrape.js`) reads the [weight chart](https://www.kingarthurbaking.com/learn/ingredient-weight-chart). It averages ranges ("5 to 6 oz") and keeps the first of duplicate rows.

It rewrites the whole file, so afterwards only bare King Arthur rows are left. To refresh the chart, scrape, compare against the committed King Arthur rows, and carry changes over by hand. Rebuilding the added rows from scratch needs the inputs in [research/README.md](../research/README.md).

**Consensus rows.** A row needs at least two independent origins, at least one of them a government dataset or a maker or test kitchen that weighed the food itself, and every pair within 10%. Nutrition labels count as one origin. Sources that copy King Arthur or USDA are detected and not counted twice. The rules and rejected candidates are in [research/reports](../research/reports).

## count-units.json

Weights of single items ("1 medium banana"), from US sources only. USDA defines the size. The app uses only the egg sizes (`src/sizes.js`).

Butter, yeast and gelatin are confirmed by manufacturers: [Cabot](https://cabotcreamery.com/blogs/food/how-many-tablespoons-in-a-stick-of-butter), [Land O'Lakes](https://www.landolakes.com/kitchen-reference/ingredients-substitutions/), [Quaker](https://www.quakeroats.com/cooking-and-recipes/baking-101/welcome-to-baking-101/ingredients-and-substitutions), [Fleischmann's](https://www.fleischmannsyeast.com/frequently-asked-questions/), [Red Star](https://redstaryeast.com/yeast-conversion-chart/) and [Knox](https://knoxgelatine.com/products) (its Canadian site; the US sources give the same 7 g). America's Test Kitchen, university extension guides and two US cooking sites were used to reject doubtful values, never to supply one; [count_units_us.md](../research/reports/count_units_us.md) has the details.

## units.json

`pnpm build:units` writes it from the table in `scripts/build-units.js`. Volumes are US customary (1 cup = 236.588 mL).

## aliases.json

Lowercase alternative name → exact ingredient name. Generic words get the usual default: "flour" is All-Purpose Flour, "yeast" is instant yeast.

`pnpm build:aliases` (`scripts/gen-aliases.js`) asks Claude Sonnet for aliases through the `claude` CLI, 25 names at a time, and drops any that don't point to a real ingredient. It keeps entries that are already there unless the model returns the same key, which overwrites the old value, so review the diff. Some entries were corrected by hand.

`pnpm test` checks that every alias resolves to its target.

## Publishing changes

The live site reads `ingredients.json`, `units.json` and `aliases.json` from S3, not from the site bundle. See [DEPLOY.md](DEPLOY.md#data-files).
