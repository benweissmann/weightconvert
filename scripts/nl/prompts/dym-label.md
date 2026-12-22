# Blind labelling for "did you mean ...?"

People typed or said these lines to a baking app that turns an ingredient amount into grams. For each line decide what a careful, knowledgeable baker behind the counter would do. You are not told what the writer had in mind; don't guess at it.

Read `data/ingredients.json` (`name`, and `gPerMl`: how heavy a volume of it is) and your input file (`{"id", "input"}` per line). Don't open any other file in the repository.

Labels (`kind`):

- `clear`: one sensible reading and no need to ask, even if the wording is loose, abbreviated or slightly misspelt. A generic word that US bakers use for one standard product ("flour", "sugar", "butter", "milk") is clear.
- `correction`: the words as written are not quite a food or amount (a serious misspelling, a speech-recognition mistake, a cut-off or garbled name, a wrong word), but there is one very likely thing they meant.
- `ambiguous`: two to four readings are truly plausible and give clearly different weights (more than about 10% apart). It can be the food or the amount. If every reading weighs the same, it is `clear`.
- `none`: the food is not in the list, or the line is not an ingredient amount. Similar names and related foods are not enough.

Write JSONL, one object per input line, in the same order:
`{"id": "...", "kind": "...", "readings": [{"ingredient": "<exact name>", "quantity": <number>, "unit": <unit or null>}]}`

- `readings`: one for `clear` and `correction`; two to four for `ambiguous`, most likely first; empty for `none`.
- `unit`: cup, tablespoon, teaspoon, stick, gram, kilogram, ounce, pound, milliliter, liter, fluid_ounce, pint, quart, or `null` for a count of whole items. "oz" is weight.
- `quantity` is a decimal. Pack counts multiply out ("two 8 oz packages" is 16 ounce).

Label by reading each line, not with a script.
