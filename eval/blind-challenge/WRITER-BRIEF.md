# Blind challenge set: writer's brief

We are building an independent test set for an app that turns one recipe ingredient
line (typed, pasted, or dictated by voice) into grams. You write the input lines AND
their structured labels. You never compute grams; a script does that from your label.

BLINDNESS RULE: do not open anything under /home/user/weightconvert or any other repo,
and do not search the web for the app. The only files you may read are this SPEC.md
and names.txt in /home/user/blind/. Invent your own phrasings.

## Output

Write JSON Lines to the path you were given, one object per line:

    {"input": "...", "ingredient": "<exact name from names.txt or null>",
     "parts": [{"quantity": <number>, "unit": "<unit>"}], "tags": ["..."]}

- `input`: exactly what the user typed/pasted/said (ASR output for voice). One ingredient per line.
- `ingredient`: copy a name EXACTLY (case, punctuation) from names.txt. null if the food is not in the list.
- `parts`: the amount the user finally means. Usually one part. Use several parts for
  compound amounts ("1 cup plus 2 tablespoons" -> [{1,cup},{2,tablespoon}];
  "1 lb 4 oz" -> [{1,pound},{4,ounce}]). Multiply out packages ("2 x 400 g tins" -> [{800,gram}];
  "two 14-ounce cans" -> [{28,ounce}]). Use decimals (0.3333 for 1/3).
- `unit`: one of cup, tablespoon, teaspoon, stick, fluid_ounce, milliliter, liter, pint, quart,
  gallon, gram, kilogram, ounce, pound, each. "oz" without "fl" means weight ounce.
  "each" is only for COUNT ITEMS in names.txt.
- `tags`: any of: dictation, asr_error, self_correction, filler, typo, abbreviation,
  unicode_fraction, word_number, range, hedge, compound, package, dual_units, metric, uk,
  vintage, blog, shorthand, out_of_db, near_miss, prep_note, brand, reordered, other.

## Labelling rules (follow exactly)

- Self-corrections: label the FINAL intended amount and ingredient.
- Ranges ("2-3 tbsp", "2 to 3"): label the midpoint (2.5 tbsp), tag range.
- Hedges (scant, heaping, generous, good, rounded, level, about, roughly): label nominal amount, tag hedge.
- Dual units ("1 cup (200g) sugar", "8 oz / 225 g"): label the WEIGHT stated (200 gram), tag dual_units.
  If two weights are given, use the gram one.
- Generic name defaults: "flour"/"plain flour" -> All-Purpose Flour; "sugar"/"white sugar"/"granulated" ->
  Sugar (granulated white); "caster sugar"/"superfine" -> Baker's Special Sugar (superfine sugar, castor sugar);
  "brown sugar"/"soft brown sugar" (packed or not) -> Brown sugar (dark or light, packed);
  "powdered/icing/confectioners' sugar" -> Confectioners' sugar (unsifted); "salt"/"table salt" -> Salt (table);
  "oil"/"vegetable oil" -> Vegetable oil; "milk"/"whole milk"/"2% milk" -> Milk (fresh);
  "heavy cream"/"double cream"/"whipping cream"/"single cream"/"light cream" ->
  Cream (heavy cream, light cream, or half & half); "half-and-half" -> Half-and-half;
  "oats"/"rolled oats"/"porridge oats" -> Oats (old-fashioned or quick-cooking);
  "cocoa"/"cocoa powder" -> Cocoa (unsweetened); "baking soda"/"bicarb"/"bicarbonate of soda" -> Baking soda;
  "cornflour" (UK) -> Cornstarch; "self-raising flour" -> Self-Rising Flour; "wholemeal flour" ->
  Whole Wheat Flour (Premium 100%); "golden syrup", "treacle" -> null (not in list);
  "eggs" (no size) -> Egg (fresh), unit each; sized eggs ("3 jumbo eggs") -> the sized Egg, whole entry;
  "egg whites"/"yolks" counted -> Egg white (fresh)/Egg yolk (fresh).
- Kosher salt by volume: always name the brand (Diamond Crystal or Morton) in the input; otherwise use weight units.
- Count items with sizes (banana, apple, potato, carrot, peach, orange, zucchini, bell pepper): the input
  must say the size. Garlic "cloves" -> Garlic (1 clove); minced garlic by spoon -> Garlic (minced).
  Yeast "packet"/"envelope" -> Yeast (1 envelope/packet, active dry or instant), each.
- Butter "stick(s)" -> ingredient Butter, unit stick.
- Don't write lines with no computable amount ("to taste", "a pinch", "butter the size of an egg", "1 can tomatoes" without size).
- Prep notes that don't change the ingredient ("sifted", "softened", "at room temperature", "divided") are fine;
  but if the note changes the entry (e.g. "chopped" walnuts vs "whole"), pick the matching entry.
- If you are unsure which entry a phrase maps to and it would change the weight by >5%, write a different line.
- out_of_db (ingredient null): foods NOT in names.txt, measured by volume or count (never by weight).
  Prefer near misses that look like a listed item but are not: ground cinnamon (only Cinnamon-Sugar is listed),
  almond extract, rice vinegar, chicken broth, soy sauce, brown rice syrup, nutmeg, cumin, paprika, ground ginger,
  red wine, cornflakes, golden syrup, ketchup, mustard, sriracha, crushed red pepper, frozen peas, etc.
  Check names.txt carefully: if a match exists, it is NOT out of db. Tag out_of_db (and near_miss when apt).

## Variety

Write like real people and real sources, not like an AI generator. Avoid repeating a template.
Vary the ingredient across the whole list (use at least 60 distinct entries per 130 lines, including
obscure ones), vary amounts (not just 1 cup / 2 tbsp), and vary word order.
