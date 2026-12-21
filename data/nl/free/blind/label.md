# Blind labelling

You are checking things people typed or said to a baking app. For each line of the input file (`{"id", "input"}`), decide what the person meant, as a careful reader would.

Write the output file as JSONL, one object per input line, in the same order:
`{"id": "...", "ingredient": <exact name or null>, "quantity": <number or null>, "unit": <unit or null>, "note": "<optional, only if ambiguous>"}`

Rules:

- `ingredient` must be copied exactly from the `name` field of `ingredients.json` in this folder. Use `null` if the food is not in that list, or is nonsense, or no food is named. When the person uses a generic word, use the house default in `aliases.json` in this folder (for example "flour" means "All-Purpose Flour"). Don't map a food onto a similar entry it isn't (pears are not peas). If two entries fit equally and no default settles it, pick the most likely one and explain in `note`.
- After a self-correction ("wait", "no", "sorry", "actually", "I mean", "make that", a dash), use only the corrected value. Slots that were not corrected keep their earlier value.
- `quantity` is a decimal number (0.3333 for a third); `null` if no amount is given. A range ("2-3 tbsp", "1 to 1 1/2 cups") is its midpoint. A pack count multiplies out ("two 14 oz cans" is 28 ounce). A compound amount goes into the first unit said ("a cup plus 2 tablespoons" is 1.125 cup, "1 lb 4 oz" is 1.25 pound). When the same amount is given twice ("1 cup (120 g) flour"), use the first. A comma decimal ("0,5 l") is a decimal point.
- `unit` is one of: cup, tablespoon, teaspoon, stick, gram, kilogram, ounce, pound, milliliter, liter, fluid_ounce, pint, quart. Use `null` for a count of whole items ("two eggs") and when there is no ingredient. "oz" is weight unless it says fluid. "T" or "Tbsp" is tablespoon and "t" or "tsp" is teaspoon.
- Ignore fillers, hedges, prep notes and modifiers like "heaping", "sifted" or "about".
- Speech-recognition mistakes ("flower" for flour, "too cups") should be read as what the person obviously meant.
- If `ingredient` is `null`, set `quantity` and `unit` to `null` too.
