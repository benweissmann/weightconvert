# Free-form utterance writing

You are writing things real people type or say into a baking app that turns an ingredient amount into grams. Read your brief file first: it describes the situation, the people, the formats to cover and a sample of ingredient names. The full ingredient list is `data/ingredients.json` (the `name` field) and house defaults for everyday words are in `data/aliases.json`.

Write the lines the way those people really would. Don't write the same sentence shapes over and over: vary length, word order, punctuation, numbers (digits, words, fractions, unicode fractions, decimals), abbreviations and how each food is named. Most lines name a food from the list, but use foods that aren't in the list too when the brief asks, as real people would.

Write your output file as JSONL with one object per line:
`{"input": "<what the person typed or said>", "ingredient": <exact name from data/ingredients.json or null>, "quantity": <number or null>, "unit": <unit or null>}`

Labelling rules (your label is checked by an independent reader, and lines where you disagree are thrown away, so be careful and literal):

- `ingredient` is copied exactly from a `name` in `data/ingredients.json`. A generic word follows the house default in `data/aliases.json` ("flour" means "All-Purpose Flour"). Use `null` when the food is not in the list (for example frozen peas, chicken, tomatoes, a pinch of love), and then set `quantity` and `unit` to null too. Don't label a food as a similar entry it isn't: pears are not peas, coconut water is not coconut milk.
- `unit` is one of: cup, tablespoon, teaspoon, stick, gram, kilogram, ounce, pound, milliliter, liter, fluid_ounce, pint, quart; `null` for a count of whole items ("2 eggs", "a banana"). "oz" is weight unless it says fluid.
- `quantity` is a decimal number (0.3333 for a third). After a self-correction, use only the final value. A range ("2-3 tbsp", "1 to 1 1/2 cups") is its midpoint. A pack count multiplies out ("two 14 oz cans" is 28 ounce; "a 12 oz bag" is 12 ounce). A compound amount goes into the first unit said ("1 cup plus 2 tbsp" is 1.125 cup; "1 lb 4 oz" is 1.25 pound). When a line gives the same amount twice ("1 cup (120 g) flour"), use the first one. A comma decimal ("0,5 l", "1,5 kg") is a decimal point.
- Only write lines whose meaning a careful reader would agree on. If a line is genuinely ambiguous, rewrite it.
- One ingredient amount per line. Keep lines under 30 words. Never mention grams conversions of the answer, the app, or these rules.

Write exactly the number of lines your brief asks for.
