# Ingredient expansion: verified to ±10% (2026-12-20)

Fuzzy's rule (2026-12-20): keep the King Arthur dataset, add anything independent sources verify to within ±10%, and list candidates for overriding King Arthur.

## Acceptance rule
- Volume: at least 2 independent origin clusters (at least 1 tier 1), no cluster rejected as an outlier, and every cluster's bias-corrected value within ±10% of the consensus.
- Liquids, syrups, dairy, fats and pastes are on the physical scale (no King Arthur bias correction); other groups are corrected to King Arthur's lighter scale.
- Count units: at least 2 independent origins within ±10%. They go in data/count-units.json, not ingredients.json, because Pipeline A strips size words and the generic names (onion, apple) would capture volume phrases. Wiring them into the parser is a follow-up.
- Measured precision of this rule on held-out King Arthur items (5-fold cross-fitting): about 63% within ±10% of King Arthur's value, 81% when sources agree within ±5%. Most misses are items where King Arthur itself differs from every other source.

## Added volume entries (59)

| Ingredient | g per cup | g/mL | origins | max spread | scale |
|---|---|---|---|---|---|
| Dried nonfat milk (instant) | 68 | 0.2878 | label, usda | ±0.0% | physical |
| Light cream | 238 | 1.0074 | fao-density, usda | ±0.7% | physical |
| Half-and-half | 239 | 1.009 | label, usda | ±0.9% | physical |
| Whipped cream | 125 | 0.5276 | ausnut, usda | ±8.0% | physical |
| Kefir (plain) | 233 | 0.9842 | cnf, usda | ±4.6% | physical |
| Cheese (pre-shredded cheddar, bagged) | 104 | 0.4396 | label, usda | ±2.7% | king-arthur |
| Eggs (whole, beaten) | 240 | 1.0149 | label, usda | ±1.2% | physical |
| Egg whites (by volume) | 242 | 1.0247 | label, usda | ±0.2% | physical |
| Egg yolks (by volume) | 238 | 1.0074 | ausnut, usda | ±3.9% | physical |
| Dried whole egg powder | 81 | 0.3438 | fao-density, usda | ±1.8% | physical |
| Liquid egg substitute | 242 | 1.0249 | cnf, label, usda | ±3.5% | physical |
| Margarine (stick) | 223 | 0.9441 | label, usda | ±1.2% | physical |
| Cocoa butter | 216 | 0.9136 | ausnut, usda | ±1.5% | physical |
| Canola oil | 219 | 0.9273 | label, usda | ±0.7% | physical |
| Sunflower oil | 228 | 0.9648 | cnf, fao-density, label, usda | ±8.6% | physical |
| Avocado oil | 219 | 0.9273 | label, usda | ±0.7% | physical |
| Peanut oil | 219 | 0.9266 | label, usda | ±0.7% | physical |
| Sesame oil | 219 | 0.9269 | label, usda | ±0.7% | physical |
| Corn oil | 219 | 0.9273 | label, usda | ±0.7% | physical |
| Black walnuts (chopped) | 119 | 0.5038 | label, usda | ±4.1% | king-arthur |
| Hazelnuts (chopped) | 114 | 0.4816 | label, usda | ±0.5% | king-arthur |
| Cashew butter | 254 | 1.0744 | label, usda | ±0.7% | physical |
| Cake Flour (bleached) | 124 | 0.5242 | label, usda | ±4.1% | king-arthur |
| Corn Flour (whole grain) | 111 | 0.4704 | bobsredmill, label, usda | ±2.6% | king-arthur |
| Arrowroot (starch) | 121 | 0.5131 | ausnut, bobsredmill, label, usda | ±3.8% | king-arthur |
| Rice (short-grain white, dry) | 199 | 0.8425 | label, usda | ±5.8% | king-arthur |
| Rice (brown, dry) | 190 | 0.8032 | label, usda | ±0.9% | king-arthur |
| Rye berries | 174 | 0.7359 | fao-density, usda | ±0.7% | king-arthur |
| Cornmeal (self-rising) | 136 | 0.5736 | label, usda | ±8.1% | king-arthur |
| Grits (dry) | 160 | 0.6758 | fao-density, label, usda | ±1.5% | king-arthur |
| Chocolate wafer crumbs | 115 | 0.488 | label, usda | ±0.3% | king-arthur |
| Cornflakes (whole) | 29 | 0.1224 | fao-density, label, usda | ±6.8% | king-arthur |
| Blueberries (wild, frozen) | 144 | 0.6093 | cnf, label, usda | ±2.4% | king-arthur |
| Raspberries (frozen) | 136 | 0.5747 | ausnut, label, usda | ±6.8% | king-arthur |
| Strawberries (frozen, whole, unsweetened) | 147 | 0.6194 | label, usda | ±3.9% | king-arthur |
| Cherries (canned, pitted, drained) | 166 | 0.7036 | ausnut, usda | ±5.0% | physical |
| Peaches (canned, drained) | 216 | 0.9111 | ausnut, usda | ±5.9% | physical |
| Pineapple (crushed, canned in juice, undrained) | 244 | 1.0316 | ausnut, label, usda | ±2.0% | physical |
| Figs (dried, whole) | 150 | 0.6323 | label, usda | ±2.0% | king-arthur |
| Prunes (pitted) | 159 | 0.6722 | label, usda | ±4.2% | king-arthur |
| Tomato purée | 253 | 1.0708 | label, usda | ±0.2% | king-arthur |
| Tomatoes (canned, diced) | 242 | 1.0231 | label, usda | ±0.7% | king-arthur |
| Marinara/pasta sauce | 258 | 1.0915 | label, usda | ±2.5% | king-arthur |
| Creamed corn | 256 | 1.0818 | label, usda | ±1.6% | king-arthur |
| Balsamic vinegar | 246 | 1.0387 | label, usda | ±3.9% | physical |
| Molasses (blackstrap) | 328 | 1.3847 | cnf, label | ±0.1% | physical |
| Date syrup | 315 | 1.3322 | ausnut, label | ±0.2% | physical |
| Chocolate syrup | 304 | 1.2856 | cnf, hersheys, label, usda | ±2.5% | physical |
| Cocoa (Dutch-process) | 89 | 0.3766 | label, usda | ±9.4% | king-arthur |
| Peanut butter chips | 173 | 0.7326 | hersheys, usda | ±4.6% | king-arthur |
| Caramel sauce | 320 | 1.3545 | ausnut, label, usda | ±6.3% | physical |
| M&M's (mini baking bits) | 194 | 0.8217 | cnf, label | ±8.8% | king-arthur |
| Sprinkles (jimmies) | 169 | 0.7146 | label, usda | ±8.4% | king-arthur |
| Nonpareils (hundreds & thousands) | 180 | 0.7609 | ausnut, label | ±2.0% | king-arthur |
| Allspice (ground) | 97 | 0.411 | label, usda | ±9.8% | king-arthur |
| Chili powder | 126 | 0.5316 | cnf, label, usda | ±6.5% | king-arthur |
| Orange marmalade | 322 | 1.3596 | cnf, label, usda | ±2.4% | physical |
| Apple butter | 277 | 1.1709 | label, usda | ±1.0% | physical |
| Dulce de leche | 305 | 1.29 | cnf, label, usda | ±1.6% | physical |

## Count units (26, in data/count-units.json)

| Item | grams each | origins | spread |
|---|---|---|---|
| Egg, whole (jumbo, without shell) | 64.5 | cnf 66.1, usda 63.0 | ±2.4% |
| Egg, whole (extra large, without shell) | 57.0 | cnf 58.1, usda 56.0 | ±1.9% |
| Egg, whole (medium, without shell) | 44.8 | cnf 45.6, usda 44.0 | ±1.8% |
| Egg, whole (small, without shell) | 38.6 | cnf 39.1, usda 38.0 | ±1.5% |
| Butter (1 stick, US) | 113.0 | cabot 113.0, usda 113.0 | ±0.0% |
| Banana (large, peeled) | 140.8 | ausnut 145.6, usda 136.0 | ±3.5% |
| Banana (medium, peeled) | 122.7 | ausnut 127.4, usda 118.0 | ±4.0% |
| Apple (large, with skin, cored) | 230.1 | ausnut 239.0, usda 221.2 | ±4.0% |
| Apple (large, peeled and cored) | 212.0 | ausnut 208.0, usda 216.0 | ±1.9% |
| Apple (medium, with skin, cored) | 165.9 | ausnut 154.8, usda 177.0 | ±7.2% |
| Apple (medium, peeled and cored) | 152.5 | ausnut 144.0, usda 161.0 | ±5.9% |
| Apple (small, with skin, cored) | 150.4 | ausnut 146.2, usda 154.7 | ±2.9% |
| Apple (small, peeled and cored) | 134.0 | ausnut 136.0, usda 132.0 | ±1.5% |
| Pear (large) | 219.5 | ausnut 212.0, usda 227.0 | ±3.5% |
| Peach (large) | 182.0 | ausnut 190.0, usda 174.0 | ±4.6% |
| Peach (small) | 128.2 | ausnut 126.5, usda 130.0 | ±1.4% |
| Lime (whole) | 69.0 | ausnut 71.0, usda 67.0 | ±3.0% |
| Orange (large, peeled) | 173.6 | ausnut 163.2, usda 184.0 | ±6.4% |
| Apricot (fresh) | 37.5 | ausnut 40.0, usda 35.0 | ±7.1% |
| Plum (fresh) | 68.2 | ausnut 70.5, usda 66.0 | ±3.4% |
| Zucchini (large) | 316.5 | ausnut 310.0, usda 323.0 | ±2.1% |
| Onion (large) | 157.0 | ausnut 164.0, usda 150.0 | ±4.7% |
| Yeast (1 envelope/packet, active dry or instant) | 7.1 | fleischmanns 7.1, redstar 7.0, usda 7.2 | ±1.6% |
| Fresh yeast (0.6 oz cake) | 17.0 | fleischmanns 17.0, usda 17.0 | ±0.0% |
| Gelatin (1 envelope, unflavored) | 7.0 | knox 7.0, usda 7.0 | ±0.0% |
| Marshmallow (1 large/regular) | 7.3 | ausnut 7.5, usda 7.2 | ±2.1% |

Not verified to ±10% (sources disagree or only one origin): medium onion (USDA 110 g, AUSNUT 137 g), medium banana passes but small does not, lemons, carrots, potatoes, sweet potatoes, cans and packages (only one source each).

## King Arthur override candidates (not applied; each needs Fuzzy's approval)

Rule from the plan: at least 3 independent tier 1 origins including USDA, their 99% interval excludes King Arthur's value (widened by KA's gram rounding), gap at least 5%, and no tier 1 origin within 5% of King Arthur. Biases learned with the item removed.

| KA ingredient | KA | consensus | gap | 99% interval | tier 1 origins | labels | comment |
|---|---|---|---|---|---|---|---|
| Dried whole milk (powdered) (1/2 cup = 50 g) | 0.4227 | 0.5382 | +27.3% | 0.453–0.6393 | ausnut 0.497, fao-density 0.562, usda 0.538 | 0.511 | Labels (0.51) also side with the sources. Recommend override. |
| Cashews (whole) (1 cup = 113 g) | 0.4776 | 0.5793 | +21.3% | 0.5001–0.6712 | everydaydelicious 0.591, fao-density 0.503, usda 0.575 | 0.485 | Labels (0.49) side with KA; whole cashews pack loosely. Recommend keeping KA. |
| Sorghum flour (1 cup = 138 g) | 0.5833 | 0.4781 | -18.0% | 0.3975–0.5749 | bobsredmill 0.512, fao-density 0.434, usda 0.478 | None | No label data. Recommend override. |
| Cranberries (dried) (1/2 cup = 57 g) | 0.4819 | 0.6541 | +35.7% | 0.5502–0.7778 | ausnut 0.607, cnf 0.735, usda 0.672 | 0.49 | Labels (0.49) side with KA; USDA/CNF/AUSNUT may describe a different product. Recommend keeping KA. |

Near misses (USDA plus one other tier 1 origin disagree with KA by 10% or more; not enough origins for the rule):

- Ginger (fresh, sliced): KA 0.9637 g/mL vs 0.4009 (-58.4%), cnf 0.394, usda 0.41
- Barley flour: KA 0.3593 g/mL vs 0.5674 (+57.9%), fao-density 0.518, usda 0.594
- Scallions (sliced): KA 0.2705 g/mL vs 0.4269 (+57.8%), fao-density 0.432, usda 0.426
- Caramel (14-16 individual pieces, 1" squares): KA 1.2004 g/mL vs 0.7117 (-40.7%), cnf 0.884, usda 0.664
- Passion fruit purée: KA 0.7608 g/mL vs 1.0286 (+35.2%), ausnut 1.089, usda 0.992
- Dried potato flakes (instant mashed potatoes): KA 0.3635 g/mL vs 0.2381 (-34.5%), fao-density 0.167, usda 0.256
- Soy flour: KA 0.5917 g/mL vs 0.4085 (-31.0%), ausnut 0.536, fao-density 0.539, usda 0.334
- Apricots (dried, diced): KA 0.541 g/mL vs 0.7075 (+30.8%), ausnut 0.756, usda 0.672
- Baking soda: KA 1.2173 g/mL vs 0.8915 (-26.8%), ausnut 0.863, usda 0.924
- Cherries (dried): KA 0.6002 g/mL vs 0.7394 (+23.2%), ausnut 0.835, usda 0.672
- Pumpkin seeds: KA 0.6763 g/mL vs 0.5507 (-18.6%), ausnut 0.568, usda 0.535
- Carrots (diced): KA 0.6002 g/mL vs 0.4913 (-18.1%), ausnut 0.451, usda 0.546
- Buttermilk powder: KA 0.6086 g/mL vs 0.4989 (-18.0%), fao-density 0.494, usda 0.503
- Potato Flour: KA 0.7777 g/mL vs 0.6418 (-17.5%), bobsredmill 0.659, usda 0.632
- Figs (dried, chopped): KA 0.6298 g/mL vs 0.7394 (+17.4%), ausnut 0.835, usda 0.672
- Masa Harina: KA 0.3931 g/mL vs 0.4557 (+15.9%), bobsredmill 0.453, usda 0.458
- Brown rice flour: KA 0.541 g/mL vs 0.6191 (+14.4%), bobsredmill 0.594, usda 0.635
- Chia seeds: KA 0.6256 g/mL vs 0.7123 (+13.9%), cnf 0.738, usda 0.705
- Ghee: KA 0.7439 g/mL vs 0.8458 (+13.7%), ausnut 0.812, usda 0.861
- Macadamia nuts (whole): KA 0.6298 g/mL vs 0.5574 (-11.5%), ausnut 0.568, usda 0.548
- Oat Flour: KA 0.3889 g/mL vs 0.4337 (+11.5%), bobsredmill 0.446, fao-density 0.45, usda 0.418
- Hazelnuts (whole): KA 0.6002 g/mL vs 0.5358 (-10.7%), ausnut 0.51, usda 0.56
- Rhubarb (sliced, 1/2" slices): KA 0.5495 g/mL vs 0.4907 (-10.7%), ausnut 0.471, usda 0.521
- Pine nuts: KA 0.6002 g/mL vs 0.5383 (-10.3%), cnf 0.475, usda 0.56
- Sesame seeds: KA 0.6002 g/mL vs 0.5394 (-10.1%), ausnut 0.549, usda 0.531
- Milk (evaporated): KA 0.9552 g/mL vs 1.0509 (+10.0%), ausnut 1.032, usda 1.06
