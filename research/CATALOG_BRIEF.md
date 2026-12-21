# Catalog-writing brief (shared by all catalog writers)

Goal: map raw source records to canonical baking ingredients by NAME ONLY, so densities can later be estimated.

Read /home/user/research/scripts/catalog.py (format) and run
  python3 /home/user/research/scripts/review.py /home/user/research/catalog/<yourfile>.py [ids...]
from /home/user/research to see what each entry matches across ~40 sources (USDA SR Legacy, FNDDS, Foundation, Canadian Nutrient File, AUSNUT, FAO density db, manufacturers, baking sites).
The observation table is /home/user/raw/all_obs.parquet (columns: source_id, kind, ingredient_raw, measure_raw, notes, gpml, grams, size ...). Query it with pandas to discover names.

Rules
1. Write ONLY your own file /home/user/research/catalog/<yourfile>.py defining ENTRIES. Do not edit other files.
2. Every King Arthur name (list: /home/user/research/ka_names.txt) that falls in your scope gets exactly one entry with ka='<exact KA name>'. KA-branded products with no generic equivalent (e.g. "Climate Blend Flour", "Easy Roll Dough Improver") still get an entry with ka set and an empty-ish pattern that matches nothing (all=[r'^$']), so we know they were considered.
3. New entries (ka=None): common baking ingredients missing from KA, in your scope. Add an entry only if it is genuinely used in home baking recipes. Aim for breadth, but quality over count.
4. Matching must be precise. A record matches only if it is the same food in the same form and state: ground vs whole, chopped vs whole, packed vs loose, sifted vs unsifted, raw vs cooked, drained vs undrained, melted vs solid, sweetened vs unsweetened. Use none/m_any/m_none to exclude mismatched forms (USDA puts form words in the measure text, e.g. "1 cup, chopped", "1 cup, packed"). When a source mixes forms you cannot separate, exclude that source for that entry. If a form difference changes density, make separate entries.
5. Exclude prepared dishes, mixes, flavored/branded variants, and recipes containing the word (e.g. "cinnamon roll" for cinnamon). Check the matched name list for every entry and tighten until every listed name is truly that ingredient.
6. Do not look up or use King Arthur's values. The review tool hides them on purpose (KA is the held-out ground truth). Judge matches by names and forms only, never by whether a number "looks right" relative to KA. You may use cross-source numeric outliers only to spot a mis-match of form (e.g. one source 2x others because it is packed).
7. Different entries may match the same record only if they are truly the same food (avoid it).
8. Each entry should have a short note when there is any ambiguity (packing, form).
9. Ingredient display names: follow KA's style, e.g. "Cinnamon (ground)", "Pecans (chopped)".

When done, run the review tool over your whole file, and reply with: number of entries (KA-linked vs new), list of new entry names, KA names you put in scope that match no source, and any judgement calls worth a second look. Under 400 words.
