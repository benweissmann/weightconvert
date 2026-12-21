# Label-matching brief

The catalog (/home/user/research/catalog/*.py, loaded with scripts/catalog.py load_entries) defines canonical baking ingredients.
Their regexes were written for government-dataset names and are NOT applied to nutrition-label data.
Your job: write /home/user/research/catalog_labels.py defining LABEL_RULES = { entry_id: dict(name_all=[...], name_any=[...], name_none=[...], ingr=[...], ingr_none=[...], m_any=[...], m_none=[...]) }
for every VOLUME catalog entry that a single-ingredient retail product can represent (flours, sugars, spices, extracts, chips, nuts, seeds, oils, syrups, honey, cocoa, dried fruit, salt, leaveners, oats, cornmeal, starches, nut butters, coconut, milk, cream, etc.).

Label observations live in /home/user/raw/all_obs.parquet where source_id in ('label-usda-branded','label-off'). Columns: ingredient_raw (product name), ingredients (ingredient list text), measure_raw (serving text e.g. "1/4 cup (30g)"), notes, gpml, brand, gtin, categories (OFF only).
Semantics: lowercased product name must match all of name_all, at least one of name_any (if given), none of name_none; lowercased ingredients text must match at least one of ingr (if given) and none of ingr_none; lowercased measure_raw+notes must match m_any (if given) and none of m_none.

Precision rules
1. Require the ingredient list to show it is that single ingredient where possible (e.g. ingr=[r'^\s*(organic )?(ground )?cinnamon\.?\s*$']). Allow common trivial additives only where the real product always has them (e.g. salt anti-caking agents, enriched flour vitamins, chips' sugar/cocoa butter/soy lecithin).
2. Same form and packing as the catalog entry's note: packed brown sugar only if the serving text says packed (labels usually do not; if not stated, skip packed entries), sifted vs unsifted, chopped vs whole nuts, shredded vs grated cheese.
3. Exclude mixes, blends, flavored, sweetened variants (unless the entry is the sweetened one), seasoned, and multi-ingredient products.
4. Do not use King Arthur Baking Company products (brand "king arthur") anywhere: exclude with a name/brand rule; the scoring script will also drop them. KA is held-out ground truth.
5. Judge by names and ingredients only. Never tune a rule to make values agree with any expected density. You may inspect the value distribution only to find mis-matched forms (e.g. a cluster at 2x).
6. Only add a rule if it matches at least 5 distinct products; report entries with fewer.

Test helper: write a small script under /home/user/research/scripts/label_review.py that applies LABEL_RULES and prints, per entry, product count, median and IQR of gpml, and 15 sample product names + ingredient snippets. Keep it; I will reuse it.

Reply (under 300 words) with: number of entries with rules, entries skipped for too few products, and any concerns.
