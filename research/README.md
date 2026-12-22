# Ingredient database research

Code that built the consensus rows in `data/ingredients.json`, `data/evidence/`, `data/count-units.json` and the King Arthur overrides.

## Inputs (not in the repo)
- Raw chart pages and per-source observation files: project files `ingredient-db/archive/` and `ingredient-db/obs/` (Claude project shared folder). Copy them to `$WC_RAW/charts` and `$WC_RAW/obs`.
- Bulk dumps, re-downloaded by URL and checked against the recorded sha256 (`ingredient-db/usda_SHA256SUMS`, `off_SHA256SUMS`):
  USDA FoodData Central SR Legacy 2018-04, Foundation 2025-12-18, FNDDS 2024-10-31, Branded 2025-12-18 (`https://fdc.nal.usda.gov/fdc-datasets/<name>.zip`), Open Food Facts CSV export.
- Scripts assume `WC_RAW=/home/user/raw` and the repo at `/home/user/weightconvert` (several still hard-code these paths).

## Order
1. `scripts/usda_obs.py`, `scripts/label_obs.py` (plus the collectors archived in project files) write `$WC_RAW/obs/*.jsonl`.
2. `scripts/combine.py` → `$WC_RAW/all_obs.parquet`.
3. `scripts/build_matches.py` → `$WC_RAW/matched.parquet` (catalog matching, origin clusters, copy detection, outlier rows).
4. `scripts/split.py` (already sealed: `split.json`), `scripts/crossfit.py` (out-of-fold validation), `scripts/source_copying.py`.
5. `scripts/select_new.py` → `reports/selection.json`; `scripts/overrides.py` → `reports/override_candidates.json`.
6. `scripts/publish.py` adds the accepted rows to an `ingredients.json` and `aliases.json` that don't have them yet. It also writes `count-units.json` by an older rule, so always run the next step after it.
7. `scripts/label_count_obs.py`, then `scripts/count_us.py`, which rewrites `count-units.json` from US sources only.
8. `scripts/apply_overrides.py`, then `scripts/gen_report.py` for `reports/expansion.md`.

`common.ka_table()` reads King Arthur values from rows with `origin: king-arthur`, and from `kaGPerMl` on override rows, so re-runs keep using King Arthur's original numbers.

Reports:
- `reports/expansion.md`: the added rows, overrides and near misses
- `reports/count_units_us.md`: weights of single items
- `reports/source_copying.md`: which sources copy King Arthur or USDA
- `reports/phase2-feasibility.md`: why ±5% agreement is out of reach for dry goods

`CATALOG_BRIEF.md`, `LABEL_BRIEF.md` and `OBS_SCHEMA.md` are the instructions the name-matching catalog and the observation files were written to.
