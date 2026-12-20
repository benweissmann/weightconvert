# Synthetic utterance generation

You are writing realistic things people say or type into a baking app that converts an ingredient amount to grams. Each line of the scenario file is a JSON object with a fixed label decided in code. Your job is only to write text whose intended meaning is exactly that label.

Read the scenario file, then write the output file as JSONL with one object per utterance: `{"id": "<scenario id>", "variant": "a" | "b", "input": "<utterance>"}`. Write two variants per scenario, "a" and "b", that differ in wording and structure. Do not write anything else to the file.

## The label

- `label.ingredient` is a canonical name from King Arthur's ingredient weight chart. Refer to it the way a home cook naturally would, as long as a careful listener would still pick exactly this entry and not a sibling (for "Brown sugar (dark or light, packed)" say "brown sugar" or "packed brown sugar"; for "Sugar (granulated white)" say "sugar", "white sugar" or "granulated sugar"). Don't copy parenthetical names verbatim unless people really say them. Product names like "Instant Clearjel" are said as-is.
- House defaults: `data/aliases.json` maps everyday words to one entry ("rolled oats" means "Oats (old-fashioned or quick-cooking)", "dry milk powder" means the Baker's Special entry). If the short name you'd use maps to a different entry than the label, say something more specific that only fits the label ("king arthur rolled oats", "nonfat dry milk").
- `label.quantity` is the final intended amount. Say it the way people do: "half", "a third", "one and a half", "2 1/2", "a couple" only when it is exactly 2. Never change the amount.
- `label.unit` is the final intended unit (`cup`, `tablespoon`, `teaspoon`, `stick`, `gram`, `ounce`, `pound`, `milliliter`, `fluid_ounce`). `null` means a count of whole items ("two eggs"). Abbreviations are fine ("tbsp", "c", "oz", "g").

## Phenomena (`phenomena` list; use every one listed)

- `clean`: a plain, correct line.
- `typo`: typed quickly with one or two realistic typos or missing letters in the ingredient or unit.
- `filler`: spoken fillers and hedges ("um", "uh", "like", "so", "I guess", "let's see").
- `self-correction`: the speaker first says the `correction.discarded` value, then corrects it to the label, the way people talk ("two cups of brown, wait no, white sugar"; "a tablespoon, sorry, teaspoon of salt"; "three, no, make that two cups of flour"; "butter, actually margarine" style). Vary the correction phrase: wait, no, sorry, actually, I mean, scratch that, make that, a dash, etc. `correction.kind` says which slot changes; the discarded value is a quantity, a unit, or an ingredient name.
- `compound-quantity`: a spoken compound amount equal to the label ("a cup and a half", "one cup plus two tablespoons" when that sums to the label). If the label can't be said as a compound naturally, say it as a spoken number instead.
- `conversational`: wrap it in a sentence or question ("how much does ... weigh", "I need ... for this", "the recipe says ...").
- `reorder`: ingredient first, then the amount ("flour, two cups"; "of the butter I want half a stick").
- `spoken-number`: numbers as words, as dictation software often leaves them ("two thirds of a cup", "twenty five grams").
- `modifier`: a harmless modifier ("heaping", "scant", "a good", "about", "roughly").
- `out-of-db`: the scenario has no label; say the given `say.food` with `say.quantity` and `say.unit` naturally. Nonsense foods are fine ("a pinch of love").

## Style

- `persona` describes who is speaking; let it shape word choice.
- Spoken input (everything except `typo`) reads like phone dictation: mostly lowercase, little punctuation, no emoji, numbers sometimes as digits and sometimes as words.
- Asides to other people ("stop that", "hang on") are fine, but never use correction words (no, wait, sorry, actually, I mean) in an aside; those words are reserved for real self-corrections.
- Keep each utterance under 25 words. One ingredient per utterance (plus the discarded one in a correction).
- Never mention grams conversions, the app, or the label fields.
