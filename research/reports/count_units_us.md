# Count units from US sources (2026-12-21)

Fuzzy asked for US-centric data, so count units were rebuilt from US sources only: USDA SR Legacy, FNDDS and Foundation portions; US manufacturers (Fleischmann's, Red Star, Knox, Cabot, Hershey's, Sun-Maid, Eagle Brand); America's Test Kitchen; and US nutrition labels (USDA Branded Foods, Open Food Facts US). The Canadian (CNF) and Australian (AUSNUT) databases used in PR 2 are gone.

## Rule
- The size must be defined by USDA (USDA's portions describe sizes by measured dimension, e.g. medium banana 7 to 7-7/8 in long).
- No US manufacturer or test-kitchen value may be more than 10% away.
- Per-item label servings for fresh produce are FDA reference amounts (148 g for any "1 medium" potato or onion, 154 g apple), which the plan classes as regulatory rather than measured. They are kept in the evidence files but do not decide acceptance.
- Only USDA plus another independent US source agreeing within 10%: butter stick, lime, yeast envelope, fresh yeast cake, gelatin envelope. The rest rest on USDA alone: there is no second independent US measurement source for produce sizes.
- Left out: size-not-stated duplicates (USDA "1 banana" etc.) and in-shell egg minimums (a legal floor, not a typical weight).

## Published (64)

| Item | grams each | sources |
|---|---|---|
| Egg, whole (jumbo, without shell) | 63.0 | usda (1) |
| Egg, whole (extra large, without shell) | 56.0 | usda (1) |
| Egg, whole (medium, without shell) | 44.0 | usda (1) |
| Egg, whole (small, without shell) | 38.0 | usda (1) |
| Butter (1 stick, US) | 113.0 | consensus (2) |
| Butter (1 pat) | 6.0 | usda (1) |
| Banana (extra large, peeled) | 152.0 | usda (1) |
| Banana (large, peeled) | 136.0 | usda (1) |
| Banana (medium, peeled) | 118.0 | usda (1) |
| Banana (small, peeled) | 101.0 | usda (1) |
| Apple (extra large, with skin, cored) | 295.0 | usda (1) |
| Apple (large, with skin, cored) | 228.5 | usda (1) |
| Apple (large, peeled and cored) | 216.0 | usda (1) |
| Apple (medium, with skin, cored) | 186.0 | usda (1) |
| Apple (medium, peeled and cored) | 161.0 | usda (1) |
| Apple (small, with skin, cored) | 161.0 | usda (1) |
| Apple (small, peeled and cored) | 132.0 | usda (1) |
| Pear (large) | 228.5 | usda (1) |
| Pear (medium) | 178.0 | usda (1) |
| Pear (small) | 151.8 | usda (1) |
| Peach (extra large) | 224.5 | usda (1) |
| Peach (large) | 174.0 | usda (1) |
| Peach (medium) | 155.5 | usda (1) |
| Peach (small) | 138.5 | usda (1) |
| Lemon (whole, medium) | 61.5 | usda (1) |
| Lemon (whole, large) | 84.0 | usda (1) |
| Lime (whole, edible portion) | 66.0 | usda (1) |
| Orange (large, peeled) | 184.0 | usda (1) |
| Orange (small, peeled) | 96.0 | usda (1) |
| Date (Medjool, pitted) | 24.0 | usda (1) |
| Date (Deglet Noor, pitted) | 7.5 | usda (1) |
| Apricot (fresh) | 35.0 | usda (1) |
| Fig (fresh, medium) | 50.0 | usda (1) |
| Mango (whole, edible flesh) | 273.0 | usda (1) |
| Plum (fresh) | 70.5 | usda (1) |
| Carrot (large) | 72.0 | usda (1) |
| Carrot (medium) | 61.0 | usda (1) |
| Carrot (small) | 50.0 | usda (1) |
| Zucchini (large) | 323.0 | usda (1) |
| Zucchini (medium) | 196.0 | usda (1) |
| Zucchini (small) | 118.0 | usda (1) |
| Sweet potato (5" long, raw) | 130.0 | usda (1) |
| Potato (large, raw, with skin) | 369.0 | usda (1) |
| Potato (medium, raw, with skin) | 213.0 | usda (1) |
| Potato (small, raw, with skin) | 170.0 | usda (1) |
| Onion (sweet, e.g. Vidalia) | 331.0 | usda (1) |
| Scallion (medium) | 15.0 | usda (1) |
| Garlic (1 clove) | 3.0 | usda (1) |
| Bell pepper (large) | 186.0 | usda (1) |
| Bell pepper (medium) | 119.0 | usda (1) |
| Bell pepper (small) | 74.0 | usda (1) |
| Celery (1 medium stalk) | 40.0 | usda (1) |
| Leek (whole, trimmed) | 87.0 | usda (1) |
| Jalapeño (1 pepper) | 14.5 | usda (1) |
| Tomato (medium) | 123.0 | usda (1) |
| Yeast (1 envelope/packet, active dry or instant) | 7.1 | consensus (3) |
| Fresh yeast (0.6 oz cake) | 17.0 | consensus (2) |
| Gelatin (1 envelope, unflavored) | 7.0 | consensus (2) |
| Evaporated milk (1 12-oz can) | 369.0 | usda (1) |
| Cream cheese (1 small 3-oz package) | 85.0 | usda (1) |
| Graham cracker (1 full sheet) | 14.8 | usda (1) |
| Marshmallow (1 large/regular) | 7.2 | usda (1) |
| Raisins (1 mini box, 0.5 oz) | 14.0 | usda (1) |
| Raisins (1 small box, 1.5 oz) | 43.0 | usda (1) |

## Rejected

- **Onion (small, medium, large)**: USDA 70 / 110 / 150 g (medium = 2-1/2 in diameter); America's Test Kitchen uses 6 / 8 / 16 oz (170 / 227 / 454 g); FDA label reference 148 g for any medium onion. The sources define "medium" differently, so no value is verifiable to 10%.
- **Baking chocolate square**: USDA 29 g (old 1 oz square); current US labels 14 g (bars now scored in 1/2 oz squares).
- Package sizes with one source only (14 oz condensed milk can, 12 oz chip bag, 2 oz yeast cake, 1 oz raisin box) are not included.
