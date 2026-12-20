# Blind labelling

You are checking utterances people said to a baking app. For each line of the input file (`{"id", "variant", "input"}`), decide what the speaker finally meant, without guessing what anyone intended to test.

Write the output file as JSONL, one object per input line:
`{"id": "...", "variant": "...", "ingredient": <exact name or null>, "quantity": <number or null>, "unit": <unit or null>, "note": "<optional, only if ambiguous>"}`

Rules:

- `ingredient` must be copied exactly from the `name` field of `data/ingredients.json`. Use `null` if the food is not in that list or is nonsense. When the speaker uses a generic word, use the house default in `data/aliases.json` (for example "flour" means "All-Purpose Flour", "sugar" means "Sugar (granulated white)"). If two entries fit equally and no default settles it, pick the most likely one and explain in `note`.
- After a self-correction ("wait", "no", "sorry", "actually", "I mean", "make that", a dash), use only the corrected value. Slots that were not corrected keep their earlier value.
- `quantity` is a number (decimal, e.g. 0.3333 for a third). Compound amounts are converted into the first unit mentioned ("a cup plus 2 tablespoons" is 1.125 cup). `null` if no amount is given.
- `unit` is one of: cup, tablespoon, teaspoon, stick, gram, kilogram, ounce, pound, milliliter, liter, fluid_ounce, pint, quart. Use `null` for a count of whole items ("two eggs") and when there is no ingredient. "oz" means ounce (weight) unless it says fluid.
- Ignore fillers, hedges and modifiers like "heaping" or "about".
- Speech-recognition mistakes ("flower" for flour, "too cups") should be read as what the speaker obviously meant.
- If `ingredient` is `null`, set `quantity` and `unit` to `null` too.
