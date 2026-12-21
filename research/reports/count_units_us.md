# Count units from US sources (2026-12-21)

Fuzzy asked for US-centric data, so count units were rebuilt from US sources only. The Canadian (CNF) and Australian (AUSNUT) databases used in PR 2 are gone.

## Sources
- Confirming: USDA SR Legacy, FNDDS and Foundation portions; US manufacturers (Fleischmann's, Red Star, Knox, Cabot, Land O'Lakes, Quaker, Hershey's, Sun-Maid, Eagle Brand); US nutrition labels for packaged goods (USDA Branded, Open Food Facts US).
- Veto only (tier 3, can reject but never confirm): America's Test Kitchen, NMSU and UC ANR extension guides, Reluctant Gourmet, Baker Bettie.

## Rule
- USDA gives the size, by its own size word or a dimension.
- Every individual USDA row for that item (all datasets and varieties) agrees within 10%.
- No other US source is more than 10% away.
- Per-item label servings for fresh produce are FDA reference amounts (148 g for any "1 medium" potato or onion, 154 g apple); they are kept in evidence but neither confirm nor veto.
- Left out: size-not-stated duplicates and in-shell egg minimums (a legal floor). The large egg is King Arthur's "Egg (fresh)" row in ingredients.json.
- Most items rest on USDA alone: no second independent US measurement of produce sizes exists in the collected sources. Items with a confirming second US source: butter stick, yeast envelope, fresh yeast cake, gelatin envelope.
- Single-source packages without a USDA row (14 oz condensed milk can, 12 oz chip bag, 2 oz yeast cake, 1 oz raisin box) are left out for the same reason produce needs USDA.

## Published (48)

| Item | grams each | sources |
|---|---|---|
| Egg, whole (jumbo, without shell) | 63.0 | usda (1) |
| Egg, whole (extra large, without shell) | 56.0 | usda (1) |
| Egg, whole (medium, without shell) | 44.0 | usda (1) |
| Egg, whole (small, without shell) | 38.0 | usda (1) |
| Butter (1 stick, US) | 113.2 | consensus (4) |
| Banana (extra large, peeled) | 152.0 | usda (1) |
| Banana (large, peeled) | 136.0 | usda (1) |
| Banana (medium, peeled) | 118.0 | usda (1) |
| Banana (small, peeled) | 101.0 | usda (1) |
| Apple (large, peeled and cored) | 216.0 | usda (1) |
| Apple (medium, peeled and cored) | 161.0 | usda (1) |
| Apple (small, peeled and cored) | 132.0 | usda (1) |
| Peach (extra large, 3" dia, pitted) | 224.5 | usda (1) |
| Peach (large, 2-3/4" dia, pitted) | 174.0 | usda (1) |
| Peach (medium, 2-2/3" dia, pitted) | 155.5 | usda (1) |
| Lemon (2-3/8" dia, peeled flesh) | 84.0 | usda (1) |
| Lime (whole, edible portion) | 66.0 | usda (1) |
| Orange (large, peeled) | 184.0 | usda (1) |
| Orange (small, peeled) | 96.0 | usda (1) |
| Date (Medjool, pitted) | 24.0 | usda (1) |
| Apricot (fresh) | 35.0 | usda (1) |
| Fig (fresh, medium) | 50.0 | usda (1) |
| Carrot (large) | 72.0 | usda (1) |
| Carrot (medium) | 61.0 | usda (1) |
| Carrot (small) | 50.0 | usda (1) |
| Zucchini (large) | 323.0 | usda (1) |
| Zucchini (small) | 118.0 | usda (1) |
| Sweet potato (5" long, raw) | 130.0 | usda (1) |
| Potato (large, raw, with skin) | 369.0 | usda (1) |
| Potato (medium, raw, with skin) | 213.0 | usda (1) |
| Potato (small, raw, with skin) | 170.0 | usda (1) |
| Scallion (medium) | 15.0 | usda (1) |
| Garlic (1 clove) | 3.0 | usda (1) |
| Bell pepper (medium) | 119.0 | usda (1) |
| Bell pepper (small) | 74.0 | usda (1) |
| Celery (1 medium stalk) | 40.0 | usda (1) |
| Leek (whole, trimmed) | 87.0 | usda (1) |
| Jalapeño (1 pepper) | 14.5 | usda (1) |
| Tomato (medium) | 123.0 | usda (1) |
| Yeast (1 envelope/packet, active dry or instant) | 7.1 | consensus (4) |
| Fresh yeast (0.6 oz cake) | 17.0 | consensus (2) |
| Gelatin (1 envelope, unflavored) | 7.0 | consensus (3) |
| Evaporated milk (1 can, 12 fl oz / 13 oz net) | 369.0 | usda (1) |
| Cream cheese (1 small 3-oz package) | 85.0 | usda (1) |
| Graham cracker (1 full sheet) | 14.8 | usda (1) |
| Marshmallow (1 large/regular) | 7.2 | usda (1) |
| Raisins (1 mini box, 0.5 oz) | 14.0 | usda (1) |
| Raisins (1 small box, 1.5 oz) | 43.0 | usda (1) |

## Rejected

- Butter (1 pat): {'usda-internal': 'USDA rows span 40.0%'}
- Apple (extra large, with skin, cored): {'unsized': 'single FNDDS row; FNDDS runs 12-16% above SR for the apple sizes both define, and SR has no extra large'}
- Apple (large, with skin, cored): {'usda-internal': 'USDA rows span 21.0%'}
- Apple (medium, with skin, cored): {'usda-internal': 'USDA rows span 19.8%'}
- Apple (small, with skin, cored): {'usda-internal': 'USDA rows span 14.6%'}
- Pear (large): {'usda-internal': 'USDA rows span 10.5%'}
- Pear (medium): {'usda-internal': 'USDA rows span 28.7%'}
- Pear (small): {'usda-internal': 'USDA rows span 16.2%'}
- Peach (small): {'usda-internal': 'USDA rows span 13.1%'}
- Lemon (whole, medium): {'usda-internal': 'USDA rows span 12.1%'}
- Date (Deglet Noor, pitted): {'usda-internal': 'USDA rows span 12.7%'}
- Mango (whole, edible flesh): {'usda-internal': 'USDA rows span 60.0%'}
- Plum (fresh): {'usda-internal': 'USDA rows span 13.6%'}
- Zucchini (medium): {'nmsu-extension': 170.1}
- Onion (large): {'atk': 453.59, 'reluctantgourmet': 225.0}
- Onion (medium): {'atk': 226.8, 'reluctantgourmet': 140.0}
- Onion (small): {'atk': 170.1, 'reluctantgourmet': 85.0}
- Onion (sweet, e.g. Vidalia): {'unsized': 'USDA "1 onion" has no size, and onion sizes are defined inconsistently across US sources'}
- Bell pepper (large): {'unsized': 'matched only SR yellow (186 g); SR green and red "1 large" rows are 164 g (13% apart)'}
- Baking chocolate (1 square, 1 oz): {'us-labels': 14.0}

Onion: USDA 70 / 110 / 150 g (medium = 2-1/2 in dia); America's Test Kitchen 170 / 227 / 454 g; Reluctant Gourmet 85 / 140 / 225 g; FDA label reference 148 g. US sources define onion sizes differently, so none is verifiable to 10%.
Baking chocolate square: USDA, Land O'Lakes and Quaker use the old 1 oz square; current US labels (20+ products) show 14 g half-ounce squares.
