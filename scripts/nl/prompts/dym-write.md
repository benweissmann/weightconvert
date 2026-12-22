# Writing lines for "did you mean ...?"

A baking app turns an ingredient amount into grams ("1 cup flour" is 120 g). It can answer, offer "did you mean ...?" options, or say it can't help. You write realistic lines that people type or say, and label what a careful, knowledgeable baker behind the counter would do with each.

Read your brief, then `data/ingredients.json` (`name`, and `gPerMl`: how heavy a volume of it is). Don't open any other file in the repository: your lines are used to test the app, so they must not be shaped by how it works.

Labels (`kind`):

- `clear`: there is one sensible reading and no need to ask, even if the wording is loose, abbreviated or slightly misspelt. A generic word that US bakers use for one standard product ("flour", "sugar", "butter", "milk") is clear.
- `correction`: the words as written are not quite a food or amount (a serious misspelling, a speech-recognition mistake, a cut-off or garbled name, a wrong word), but there is one very likely thing they meant. A baker would say "do you mean X?" and nearly always be right.
- `ambiguous`: two to four readings are truly plausible, a baker would want to know which, and the readings give clearly different weights (more than about 10% apart). It can be the food (a word covering several list entries) or the amount (numbers that can be read two ways). If every reading weighs the same, for example because the amount is already a weight ("8 oz chocolate"), it is not ambiguous: label it `clear` with any one of the readings.
- `none`: the food is not in the list, or the line is not an ingredient amount. Offering a list entry would be wrong or silly. Similar names and related foods are not enough: "soy sauce" is not "Pizza sauce", peas are not pears.

JSONL, one object per line:
`{"input": "...", "kind": "clear|correction|ambiguous|none", "readings": [{"ingredient": "<exact name from the list>", "quantity": <number>, "unit": <unit or null>}]}`

- `readings`: one for `clear` and `correction`; two to four for `ambiguous`, most likely first; empty for `none`.
- `unit`: cup, tablespoon, teaspoon, stick, gram, kilogram, ounce, pound, milliliter, liter, fluid_ounce, pint, quart, or `null` for a count of whole items. "oz" is weight.
- `quantity` is a decimal. Pack counts multiply out ("two 8 oz packages" is 16 ounce).

Write the way people really do, and vary foods, wording, amounts, units and kinds of mistake. Spread the lines over the whole ingredient list, not the first foods that come to mind. Don't repeat a food more than three times. Write exactly the number of lines per kind that your brief gives, in mixed order. Write the lines yourself, one by one; don't generate them with a script.
