# WeightConvert

Type or say an ingredient amount and get its weight in grams: "1/2 c flour" is 60 g. It runs at [convert.fuzzy.codes](https://convert.fuzzy.codes).

It copes with fractions, abbreviations, typos and speech. "Two cups, no wait, three cups of sugar" is 594 g.

## How it works

Converting a volume to a weight takes two steps: work out what the line says, then look up how much that ingredient weighs.

**Reading the line.** Two readers look at every line.

- A rule-based parser finds the amount, the unit and the ingredient. It knows about 4,200 alternative names and tolerates misspellings. It answers instantly.
- A small neural network (32 million parameters, a 45 MB download on the first visit) reads the same line and picks the likeliest ingredient, unit and amount from fixed lists. It handles loose phrasing better.

A third, much smaller model estimates how likely each reader is to be right. The app shows the better answer, or none if both look doubtful. The network never produces a weight itself; it only says what was asked for.

If one word is ambiguous or looks like a slip, the app shows the likeliest weight and underlines that word. Tapping it lists the other readings.

**Looking up the weight.** The weight is amount × volume of the unit × density of the ingredient. The table has 368 ingredients. Lines that already give a weight ("8 oz butter") skip the density, and eggs are weighed by the piece.

The Details panel under each answer shows what the parser and the network read, and links to the source of the weight.

**Where it runs.** All of this happens in your browser, so what you type isn't sent anywhere. The microphone uses your browser's own speech recognition, which may send audio to the browser's maker.

## How accurate the weights are

A cup of a dry ingredient isn't a fixed weight. It depends on how it was scooped, sifted or packed, and published sources for flours, nuts and other dry goods often differ by 10% or more. The app follows King Arthur's figures, so it matches recipes that use them. Liquids vary much less.

## Where the weights come from

**King Arthur Baking.** 322 of the 368 ingredients come straight from the [King Arthur Ingredient Weight Chart](https://www.kingarthurbaking.com/learn/ingredient-weight-chart), © King Arthur Baking Company. This project is not affiliated with King Arthur.

**Combined sources.** 45 ingredients that the chart lacks were added where at least two independent sources agree within 10%. For dry goods, the combined figure is adjusted to match King Arthur's lighter way of filling a cup. One King Arthur value, dried whole milk, was replaced because the other sources all put it at least 20% higher.

| Source | Used for |
|---|---|
| [USDA FoodData Central](https://fdc.nal.usda.gov/) (SR Legacy, Foundation Foods, FNDDS), U.S. Department of Agriculture, Agricultural Research Service. Public domain. | Most of the 45, dried whole milk, and egg sizes other than large |
| Nutrition labels, from USDA's Branded Foods and [Open Food Facts](https://world.openfoodfacts.org/) | Most of the 45 |
| [Canadian Nutrient File](https://open.canada.ca/data/en/dataset/1b6139bd-ed7e-4043-bc28-ff00e10f3109), Health Canada | Chili powder, dulce de leche, egg substitute, blackstrap molasses (elsewhere it mostly repeats USDA, so it wasn't counted separately) |
| [AUSNUT 2023](https://www.foodstandards.gov.au/science-data/food-nutrient-databases/ausnut), © Food Standards Australia New Zealand, [CC BY 3.0 AU](https://creativecommons.org/licenses/by/3.0/au/) | Arrowroot, canned cherries, peaches and pineapple, cocoa butter, date syrup, dried whole milk |
| [FAO/INFOODS Density Database 2.0](https://openknowledge.fao.org/handle/20.500.14283/ap815e) (2012), Food and Agriculture Organization of the United Nations | Dried whole egg, sunflower oil, dried whole milk |
| [Bob's Red Mill flour weight chart](https://bobsredmill.com/articles/bobs-red-mill-flour-weight-chart) | Arrowroot, corn flour |
| [Hershey's](https://www.hersheyland.com/products/hersheys-chocolate-syrup-24-oz-bottle.html) product label | Chocolate syrup |

Open Food Facts data is available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/). Canadian Nutrient File data contains information licensed under the [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada).

Every combined weight has a file in [data/evidence](data/evidence) with the individual measurements and links. That folder also holds weights for single items such as a medium banana or a stick of butter. Apart from the egg sizes, the app doesn't use those yet. They come from USDA, with butter, yeast and gelatin confirmed by [Cabot](https://cabotcreamery.com/blogs/food/how-many-tablespoons-in-a-stick-of-butter), [Land O'Lakes](https://www.landolakes.com/kitchen-reference/ingredients-substitutions/), [Quaker](https://www.quakeroats.com/cooking-and-recipes/baking-101/welcome-to-baking-101/ingredients-and-substitutions), [Fleischmann's](https://www.fleischmannsyeast.com/frequently-asked-questions/), [Red Star](https://redstaryeast.com/yeast-conversion-chart/) and [Knox](https://knoxgelatine.com/products).

## Where the model comes from

The network is a fine-tuned copy of [Ettin 32M](https://huggingface.co/jhu-clsp/ettin-encoder-32m) (MIT license), from Weller et al., [Seq vs Seq: An Open Suite of Paired Encoders and Decoders](https://arxiv.org/abs/2507.11412), 2025. It runs in the browser on [ONNX Runtime Web](https://onnxruntime.ai/).

Its training text is synthetic: about 22,000 example lines, some generated by a script and the rest written by Claude models. Claude also wrote most of the list of alternative names. No recordings or user data were used.
