# Observation file format (JSONL, one object per line)

Write to /home/user/raw/obs/<source_id>.jsonl. One line per (ingredient, measure) value printed by a source.

Required fields:
- source_id: short slug, e.g. "domino", "cnf", "seriouseats-bravetart"
- source_name: human name
- tier: 1 (government dataset, or a test kitchen / manufacturer that weighed it itself), 2 (product nutrition label), 3 (aggregator / unknown provenance; discovery only)
- url: page or file the value came from
- archive_path: local path of the archived copy under /home/user/raw/charts/<source_id>/ (raw HTML/PDF/CSV exactly as downloaded)
- archive_sha256: sha256 of that archived file
- fetched_at: ISO UTC time
- ingredient_raw: ingredient name exactly as the source prints it
- measure_raw: the volume or count text exactly as printed, e.g. "1 cup", "1 tbsp", "1 medium (7\" to 7-7/8\" long)", "250 mL"
- kind: "volume" or "count"
- qty: number (e.g. 0.25 for 1/4 cup); null for count items
- unit: one of cup, tbsp, tsp, ml, l, floz, or for count: "each"
- unit_system: "us" (cup 236.588 mL), "label" (US nutrition-label cup 240 mL / tbsp 15 / tsp 5), "metric" (cup 250, tbsp 15, tsp 5), "au" (cup 250, tbsp 20, tsp 5), "uk" (fl oz 28.41), or "unknown"
- size: for count items the size word ("small","medium","large","extra large","jumbo", or "" if none); "" for volume
- grams: number as printed (convert oz to g with 28.3495 and set grams_from_oz=true)
- grams_from_oz: bool
- snippet: verbatim text from the archived file (a row or sentence) that contains both the measure and the weight; must be findable in the archive with a plain substring search after HTML tag stripping and whitespace collapsing
- origin_note: what the source says about how it got the number (e.g. "weighed in our test kitchen", "per USDA", "spoon and level", "dip and sweep", "not stated"), plus any citation to another source
- method: "spoon","dip","sifted","packed","not stated" etc. if stated
- notes: anything else (e.g. form: chopped/whole/ground/melted)

Rules: Only record numbers that appear in the archived file. Never fill a value from memory. Do not compute or average; record each printed value. If a page shows both oz and g, record the gram value. If a source gives a range, record both ends as two lines with notes "range low"/"range high".
