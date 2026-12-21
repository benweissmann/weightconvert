# Ingredient expansion: verified to ±10%

Fuzzy's rule (2026-12-20): keep the King Arthur dataset, add anything independent sources verify to within ±10%, and list candidates for overriding King Arthur.

## Acceptance rule
- Volume: at least 2 independent origin clusters (at least 1 tier 1) and every pair of origins within 10% of each other. One outlier origin may be dropped only if 3 remain.
- Label data (USDA Branded, Open Food Facts, manufacturer Nutrition Facts) is one origin, and counts only when the typical serving is at least 5 g (whole-gram rounding finer than ±10%).
- Copy handling: CNF/AUSNUT/FAO values that reproduce USDA within 1% join the USDA origin; sources that reproduce King Arthur on half or more of their overlap are excluded; single rows more than 15% from their own source's median are dropped as typos.
- Liquids, syrups, dairy, fats and pastes are on the physical scale, with plausibility bounds for oils (0.88–0.96 g/mL) and liquid dairy and egg (0.98–1.10). Other groups are corrected to King Arthur's lighter scale; evidence files show raw and corrected values.
- Count units: at least 2 independent origins with every pair within 10%. They are in data/count-units.json, not wired into the parser (Pipeline A strips size words).
- Measured precision on held-out King Arthur items (5-fold cross-fitting, earlier looser rule): about 63% within ±10% of King Arthur, 81% when origins agree within ±5%. Most misses are items where King Arthur differs from every other source.

## Added volume entries (45)

| Ingredient | g per cup | g/mL | origins (raw g/mL) | pairwise spread | scale |
|---|---|---|---|---|---|
| Dried nonfat milk (instant) | 68 | 0.2879 | label 0.2878, usda 0.2879 | 0.0% | physical |
| Half-and-half | 239 | 1.009 | label 1.0, usda 1.0178 | 1.8% | physical |
| Cheese (pre-shredded cheddar, bagged) | 103 | 0.4373 | label 0.4667, usda 0.4311 | 6.2% | king-arthur |
| Eggs (whole, beaten) | 240 | 1.0149 | label 1.0025, usda 1.0271 | 2.4% | physical |
| Egg whites (by volume) | 242 | 1.0247 | label 1.0222, usda 1.0271 | 0.5% | physical |
| Dried whole egg powder | 81 | 0.3441 | fao-density 0.35, usda 0.3381 | 3.5% | physical |
| Liquid egg substitute | 242 | 1.0216 | cnf 1.0609, label 0.9992, usda 1.0144 | 6.2% | physical |
| Margarine (stick) | 223 | 0.9442 | label 0.9333, usda 0.9547 | 2.3% | physical |
| Cocoa butter | 216 | 0.9136 | ausnut 0.9, usda 0.9206 | 2.3% | physical |
| Canola oil | 219 | 0.9272 | label 0.9333, usda 0.9214 | 1.3% | physical |
| Sunflower oil | 222 | 0.938 | fao-density 0.96, label 0.9333, usda 0.9207 | 4.3% | physical |
| Avocado oil | 219 | 0.9272 | label 0.9333, usda 0.9214 | 1.3% | physical |
| Peanut oil | 219 | 0.9265 | label 0.9333, usda 0.92 | 1.5% | physical |
| Sesame oil | 219 | 0.9269 | label 0.9333, usda 0.9207 | 1.4% | physical |
| Corn oil | 219 | 0.9272 | label 0.9333, usda 0.9214 | 1.3% | physical |
| Black walnuts (chopped) | 119 | 0.5039 | label 0.5, usda 0.5283 | 7.7% | king-arthur |
| Hazelnuts (chopped) | 114 | 0.4817 | label 0.5, usda 0.4861 | 0.9% | king-arthur |
| Cashew butter | 254 | 1.0745 | label 1.0667, usda 1.082 | 1.4% | physical |
| Sunflower seed butter | 254 | 1.0742 | label 1.0667, usda 1.0815 | 1.4% | physical |
| Cake Flour (bleached) | 124 | 0.5248 | label 0.5248, usda 0.5791 | 8.1% | king-arthur |
| Corn Flour (whole grain) | 111 | 0.4699 | bobsredmill 0.5241, label 0.4997, usda 0.4945 | 4.8% | king-arthur |
| Arrowroot (starch) | 121 | 0.513 | ausnut 0.51, bobsredmill 0.6087, label 0.5333, usda 0.541 | 7.6% | king-arthur |
| Rice (short-grain white, dry) | 199 | 0.8429 | label 0.75, usda 0.8453 | 9.7% | king-arthur |
| Rice (brown, dry) | 190 | 0.8034 | label 0.75, usda 0.7819 | 1.4% | king-arthur |
| Grits (dry) | 160 | 0.6754 | label 0.6275, usda 0.6593 | 2.2% | king-arthur |
| Chocolate wafer crumbs | 115 | 0.488 | label 0.4581, usda 0.4734 | 0.5% | king-arthur |
| Blueberries (wild, frozen) | 141 | 0.5977 | label 0.5833, usda 0.5917 | 0.3% | king-arthur |
| Strawberries (frozen, whole, unsweetened) | 147 | 0.6196 | label 0.5833, usda 0.6298 | 6.8% | king-arthur |
| Cherries (canned, pitted, drained) | 166 | 0.7036 | ausnut 0.67, usda 0.7214 | 7.7% | physical |
| Peaches (canned, drained) | 216 | 0.9111 | ausnut 0.86, usda 0.9383 | 9.1% | physical |
| Pineapple (crushed, canned in juice, undrained) | 244 | 1.0317 | ausnut 1.02, label 1.0167, usda 1.0524 | 3.5% | physical |
| Figs (dried, whole) | 150 | 0.6323 | label 0.6667, usda 0.6298 | 3.8% | king-arthur |
| Prunes (pitted) | 159 | 0.6723 | label 0.6667, usda 0.7052 | 7.9% | king-arthur |
| Tomato purée | 253 | 1.071 | label 1.05, usda 1.0567 | 0.5% | king-arthur |
| Tomatoes (canned, diced) | 242 | 1.0234 | label 1.0083, usda 1.0059 | 1.4% | king-arthur |
| Marinara/pasta sauce | 258 | 1.0918 | label 1.0417, usda 1.099 | 4.3% | king-arthur |
| Creamed corn | 256 | 1.0821 | label 1.0417, usda 1.082 | 2.7% | king-arthur |
| Balsamic vinegar | 246 | 1.0389 | label 1.0, usda 1.0778 | 7.8% | physical |
| Molasses (blackstrap) | 328 | 1.3845 | cnf 1.3863, label 1.383 | 0.2% | physical |
| Date syrup | 315 | 1.3322 | ausnut 1.33, label 1.3333 | 0.3% | physical |
| Chocolate syrup | 305 | 1.2883 | label 1.2667, usda 1.3096 | 3.4% | physical |
| Chili powder | 122 | 0.5171 | cnf 0.5185, usda 0.5444 | 8.7% | king-arthur |
| Orange marmalade | 318 | 1.3431 | label 1.3333, usda 1.3525 | 1.4% | physical |
| Apple butter | 277 | 1.1708 | label 1.1821, usda 1.1601 | 1.9% | physical |
| Dulce de leche | 305 | 1.2881 | cnf 1.3102, label 1.2832, usda 1.2764 | 2.6% | physical |

## Count units (21, in data/count-units.json)

| Item | grams each | origins |
|---|---|---|
| Egg, whole (jumbo, without shell) | 64.5 | cnf 66.1, usda 63.0 |
| Egg, whole (extra large, without shell) | 57.0 | cnf 58.1, usda 56.0 |
| Egg, whole (medium, without shell) | 44.8 | cnf 45.6, usda 44.0 |
| Egg, whole (small, without shell) | 38.6 | cnf 39.1, usda 38.0 |
| Butter (1 stick, US) | 113.0 | cabot 113.0, usda 113.0 |
| Banana (large, peeled) | 140.8 | ausnut 145.6, usda 136.0 |
| Banana (medium, peeled) | 122.7 | ausnut 127.4, usda 118.0 |
| Apple (large, with skin, cored) | 229.1 | ausnut 239.0, usda 219.2 |
| Apple (large, peeled and cored) | 212.0 | ausnut 208.0, usda 216.0 |
| Apple (small, peeled and cored) | 134.0 | ausnut 136.0, usda 132.0 |
| Pear (large) | 219.5 | ausnut 212.0, usda 227.0 |
| Peach (large) | 182.0 | ausnut 190.0, usda 174.0 |
| Peach (small) | 128.2 | ausnut 126.5, usda 130.0 |
| Lime (whole, edible portion) | 69.0 | ausnut 71.0, usda 67.0 |
| Plum (fresh) | 68.2 | ausnut 70.5, usda 66.0 |
| Zucchini (large) | 316.5 | ausnut 310.0, usda 323.0 |
| Onion (large) | 157.0 | ausnut 164.0, usda 150.0 |
| Yeast (1 envelope/packet, active dry or instant) | 7.1 | fleischmanns 7.1, redstar 7.0, usda 7.2 |
| Fresh yeast (0.6 oz cake) | 17.0 | fleischmanns 17.0, usda 17.0 |
| Gelatin (1 envelope, unflavored) | 7.0 | knox 7.0, usda 7.0 |
| Marshmallow (1 large/regular) | 7.3 | ausnut 7.5, usda 7.2 |

## King Arthur overrides

Rule: at least 3 independent tier 1 origins including USDA; their 99% interval excludes King Arthur's value (widened by KA's gram rounding); gap at least 5%; no tier 1 origin within 5% of King Arthur, by raw or by bias-corrected value. Biases learned with the item removed.

- **Dried whole milk (powdered)** (1/2 cup): KA 50 g (0.4227 g/mL) vs consensus 0.5396 g/mL (+27.7%). Raw: ausnut 0.52, fao-density 0.56, usda 0.541; labels 0.511. Applied (approved by Fuzzy 2026-12-21).
- **Sorghum flour**: approved on 2026-12-21 but withdrawn after review. Bob's Red Mill's raw value (140 g/cup) agrees with King Arthur (138 g); only the bias-corrected value disagreed. KA kept.
- **Cashews (whole), Cranberries (dried)**: no longer pass with the raw-value check; KA kept as recommended.

Near misses (USDA plus one other tier 1 origin disagree with KA by 10% or more):

- Barley flour: KA 0.3593 vs 0.5819 g/mL (+62.0%); raw fao-density 0.61, usda 0.626
- Scallions (sliced): KA 0.2705 vs 0.4271 g/mL (+57.9%); raw fao-density 0.44, usda 0.421
- Caramel (14-16 individual pieces, 1" squares): KA 1.2004 vs 0.7671 g/mL (-36.1%); raw cnf 0.93, usda 0.676
- Passion fruit purée: KA 0.7608 vs 1.0286 g/mL (+35.2%); raw ausnut 1.14, usda 0.998
- Dried potato flakes (instant mashed potatoes): KA 0.3635 vs 0.2381 g/mL (-34.5%); raw fao-density 0.21, usda 0.254
- Cranberries (dried): KA 0.4819 vs 0.6423 g/mL (+33.3%); raw ausnut 0.61, usda 0.676
- Apricots (dried, diced): KA 0.541 vs 0.7075 g/mL (+30.8%); raw ausnut 0.76, usda 0.676
- Soy flour: KA 0.5917 vs 0.4129 g/mL (-30.2%); raw ausnut 0.56, fao-density 0.669, usda 0.357
- Baking soda: KA 1.2173 vs 0.8915 g/mL (-26.8%); raw ausnut 0.91, usda 0.936
- Cherries (dried): KA 0.6002 vs 0.7394 g/mL (+23.2%); raw ausnut 0.84, usda 0.676
- Pumpkin seeds: KA 0.6763 vs 0.5507 g/mL (-18.6%); raw ausnut 0.58, usda 0.545
- Buttermilk powder: KA 0.6086 vs 0.4987 g/mL (-18.1%); raw fao-density 0.5, usda 0.507
- Carrots (diced): KA 0.6002 vs 0.4913 g/mL (-18.1%); raw ausnut 0.46, usda 0.541
- Figs (dried, chopped): KA 0.6298 vs 0.7394 g/mL (+17.4%); raw ausnut 0.84, usda 0.676
- Masa Harina: KA 0.3931 vs 0.4557 g/mL (+15.9%); raw bobsredmill 0.515, usda 0.482
- Baking powder: KA 0.8115 vs 0.9368 g/mL (+15.4%); raw ausnut 0.91, fao-density 0.9, usda 0.936
- Brown rice flour: KA 0.541 vs 0.6191 g/mL (+14.4%); raw bobsredmill 0.676, usda 0.668
- Chia seeds: KA 0.6256 vs 0.7119 g/mL (+13.8%); raw cnf 0.72, usda 0.71
- Ghee: KA 0.7439 vs 0.8458 g/mL (+13.7%); raw ausnut 0.85, usda 0.866
- Oat Flour: KA 0.3889 vs 0.4359 g/mL (+12.1%); raw bobsredmill 0.507, fao-density 0.53, usda 0.44
- Macadamia nuts (whole): KA 0.6298 vs 0.5574 g/mL (-11.5%); raw ausnut 0.58, usda 0.558
- Hazelnuts (whole): KA 0.6002 vs 0.5358 g/mL (-10.7%); raw ausnut 0.52, usda 0.571
- Rhubarb (sliced, 1/2" slices): KA 0.5495 vs 0.4907 g/mL (-10.7%); raw ausnut 0.48, usda 0.516
- Sesame seeds: KA 0.6002 vs 0.5394 g/mL (-10.1%); raw ausnut 0.56, usda 0.541
- Milk (evaporated): KA 0.9552 vs 1.0509 g/mL (+10.0%); raw ausnut 1.08, usda 1.065
