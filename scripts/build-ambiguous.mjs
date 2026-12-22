// Food words that cover several database rows of clearly different weight, and what to offer for each.
// Source of truth for data/ambiguous.json (this script checks names and writes it):
//   node scripts/build-ambiguous.mjs
//
// How the list was made: every word (and span of up to three words) that occurs in two or more database rows
// whose weights per volume differ by over 10% was reviewed, plus everyday words for such groups ("nuts",
// "syrup"). A word is listed when a baker would want to know which one is meant. Words with one standard meaning
// ("flour", "sugar", "milk", "oil") are left out on purpose, although many rows contain them.
// Options are in order of likelihood. Rows that weigh the same are merged when the app reads the table, so
// options may be listed freely; a word whose options all weigh the same is an answer, not a question.
import { writeFileSync } from 'fs'
import { ingredients, ROOT } from './nl/label.mjs'

const SHREDDED = ['Coconut (sweetened, shredded)|sweetened, shredded', 'Coconut (unsweetened, shredded)|unsweetened, shredded']
const DRY_MILK = ["Dried milk (Baker's Special Dry Milk)|baker's dry milk", 'Dried nonfat milk (powdered)|nonfat', 'Dried nonfat milk (instant)|instant nonfat', 'Dried whole milk (powdered)|whole']
const BLOCK_CHOC = ['Chocolate (chopped)|chopped', 'Chocolate Chips|chips', 'Chocolate Chunks|chunks']
const T = [
  ['kosher salt, kosher, coarse salt, coarse kosher salt, flaky salt, flaky sea salt, coarse sea salt', 'Salt (Kosher, Diamond Crystal)|Diamond Crystal', "Salt (Kosher, Morton's)|Morton's"],
  ['coconut', ...SHREDDED, 'Coconut (unsweetened, large flakes)|unsweetened, large flakes', 'Coconut (unsweetened, desiccated)|desiccated', 'Coconut (toasted)|toasted', 'Coconut Flour|coconut flour'],
  ['shredded coconut, grated coconut', ...SHREDDED],
  ['dried coconut', ...SHREDDED, 'Coconut (unsweetened, desiccated)|desiccated', 'Coconut (unsweetened, large flakes)|unsweetened, large flakes'],
  ['coconut flakes, flaked coconut, flake coconut', 'Coconut (sweetened, shredded)|sweetened, shredded', 'Coconut (unsweetened, large flakes)|unsweetened, large flakes'],
  ['unsweetened coconut', 'Coconut (unsweetened, shredded)|shredded', 'Coconut (unsweetened, desiccated)|desiccated', 'Coconut (unsweetened, large flakes)|large flakes'],
  ['cherry', 'Cherries (fresh, pitted, chopped)|fresh, chopped', 'Cherries (canned, pitted, drained)|canned', 'Cherries (frozen)|frozen', 'Cherries (dried)|dried', 'Cherries (candied)|candied'],
  ['cranberry', 'Cranberries (fresh or frozen)|fresh or frozen', 'Cranberries (dried)|dried'],
  ['strawberry', 'Strawberries (fresh sliced)|fresh, sliced', 'Strawberries (frozen, whole, unsweetened)|frozen, whole'],
  ['fresh berry', 'Raspberries (fresh)|raspberries', 'Blueberries (fresh or frozen)|blueberries', 'Strawberries (fresh sliced)|strawberries, sliced'],
  ['pineapple', 'Pineapple (fresh or canned, diced)|diced', 'Pineapple (crushed, canned in juice, undrained)|crushed', 'Pineapple (crushed, drained)|crushed, drained', 'Pineapple (dried)|dried'],
  ['canned pineapple, tinned pineapple', 'Pineapple (fresh or canned, diced)|diced', 'Pineapple (crushed, canned in juice, undrained)|crushed', 'Pineapple (crushed, drained)|crushed, drained'],
  ['peach', 'Peaches (peeled and diced)|fresh, diced', 'Peaches (canned, drained)|canned, drained'],
  ['chocolate', ...BLOCK_CHOC, 'Cocoa (unsweetened)|cocoa powder', 'Chocolate syrup|syrup'],
  ['dark chocolate, semisweet chocolate, semi sweet chocolate, bittersweet chocolate, milk chocolate, baking chocolate, chopped chocolate, cooking chocolate, plain chocolate', ...BLOCK_CHOC],
  ['chip', 'Chocolate Chips|chocolate chips', 'White Chocolate Chips|white chocolate chips', 'Mini chocolate chips|mini chocolate chips'],
  ['nut, mixed nut', 'Walnuts (chopped)|chopped walnuts', 'Pecans (diced)|chopped pecans', 'Almonds, whole (unblanched)|whole almonds', 'Hazelnuts (whole)|whole hazelnuts', 'Walnuts (whole)|whole walnuts'],
  ['chopped nut, chopped mixed nut, diced nut, crushed nut', 'Walnuts (chopped)|walnuts', 'Pecans (diced)|pecans', 'Hazelnuts (chopped)|hazelnuts', 'Cashews (chopped)|cashews'],
  ['whole nut', 'Almonds, whole (unblanched)|almonds', 'Hazelnuts (whole)|hazelnuts', 'Walnuts (whole)|walnuts', 'Pecans (whole)|pecans'],
  // a leading "=" matches the word as written: "a cup of peanut" is a name cut short, "a cup of peanuts" is not
  ['=peanut, =groundnut', 'Peanuts (whole, shelled)|whole', 'Peanut butter|butter', 'Peanut oil|oil'],
  ['=almond', 'Almonds, whole (unblanched)|whole', 'Almond Flour|flour', 'Almonds (sliced)|sliced', 'Almond butter|butter'],
  ['=cashew', 'Cashews (whole)|whole', 'Cashew butter|butter'],
  ['=pistachio', 'Pistachio nuts (shelled)|shelled nuts', 'Pistachio Paste|paste'],
  ['sesame', 'Sesame seeds|seeds', 'Sesame oil|oil', 'Tahini paste|tahini'],
  ['sunflower', 'Sunflower seeds|seeds', 'Sunflower oil|oil', 'Sunflower seed butter|seed butter'],
  ['=olive', 'Olive oil|oil', 'Olives (sliced)|sliced olives'],
  ['=date', 'Dates (chopped)|chopped', 'Date syrup|syrup'],
  ['=apple', 'Apples (peeled, sliced)|fresh, sliced', 'Applesauce|applesauce', 'Apples (dried, diced)|dried'],
  ['=pumpkin', 'Pumpkin purée|purée', 'Pumpkin seeds|seeds'],
  ['=marshmallow', 'Marshmallows (mini)|mini marshmallows', 'Marshmallow Fluff®|fluff'],
  ['=potato', 'Mashed potatoes|mashed', 'Dried potato flakes (instant mashed potatoes)|flakes', 'Potato Flour|flour'],
  ['potato powder', 'Potato Flour|flour', 'Potato starch|starch', 'Dried potato flakes (instant mashed potatoes)|flakes'],
  ['cacao', 'Cocoa (unsweetened)|cocoa powder', 'Cacao nibs|nibs'],
  ['rye', 'Medium Rye Flour|flour', 'Rye flakes|flakes', 'Rye Chops|chops'],
  ['maize', 'Corn (fresh or frozen)|kernels', 'Cornmeal (yellow, Quaker)|cornmeal', 'Corn Flour (whole grain)|corn flour'],
  ['almond', 'Almonds, whole (unblanched)|whole', 'Almonds (slivered)|slivered', 'Almonds (sliced)|sliced'],
  ['ground almond', 'Almond meal|almond meal', 'Almond Flour|almond flour'],
  ['walnut', 'Walnuts (whole)|whole or halves', 'Walnuts (chopped)|chopped'],
  ['hazelnut, filbert', 'Hazelnuts (whole)|whole', 'Hazelnuts (chopped)|chopped'],
  ['nut butter', 'Peanut butter|peanut', 'Almond butter|almond', 'Cashew butter|cashew'],
  ['nut flour, nut meal', 'Almond Flour|almond flour', 'Hazelnut flour|hazelnut flour', 'Almond meal|almond meal'],
  ['garlic', 'Garlic (minced)|minced', 'Garlic (peeled and sliced)|sliced'],
  ['carrot', 'Carrots (grated)|grated', 'Carrots (diced)|diced', 'Carrots (cooked and puréed)|cooked and puréed'],
  ['tomato', 'Tomatoes (canned, diced)|canned, diced', 'Sundried tomatoes (dry pack)|sun-dried'],
  ['syrup', 'Corn syrup|corn', 'Maple syrup|maple', 'Chocolate syrup|chocolate', 'Agave syrup|agave', 'Malt syrup|malt'],
  ['milk powder, powdered milk, dry milk, dried milk, dry milk powder, dried milk powder', ...DRY_MILK],
  ['nonfat dry milk, nonfat milk powder, skim milk powder, dried nonfat milk, powdered nonfat milk, nonfat dry milk powder, powdered skim milk, dried skim milk', 'Dried nonfat milk (powdered)|regular powder', 'Dried nonfat milk (instant)|instant'],
  ['canned milk, tinned milk, can milk', 'Milk (evaporated)|evaporated', 'Sweetened condensed milk|sweetened condensed'],
  ['oatmeal, porridge, porridge oat', 'Oats (old-fashioned or quick-cooking)|dry oats', 'Oats (prepared)|cooked'],
  ['brown rice', 'Rice (brown, dry)|dry', 'Brown rice (cooked)|cooked'],
  ['brown', 'Brown sugar (dark or light, packed)|brown sugar', 'Rice (brown, dry)|brown rice', 'Brown rice flour|brown rice flour'],
  ['raw sugar', 'Turbinado sugar (raw)|turbinado', 'Demerara sugar|demerara'],
  ['coarse sugar, crunchy sugar', 'Sparkling Sugar|sparkling', 'Turbinado sugar (raw)|turbinado', 'Swedish Pearl Sugar|pearl'],
  ['sweetener, sugar substitute, artificial sweetener, sugar free sweetener', 'Sugar substitute (Splenda)|Splenda', 'Baking Sugar Alternative|baking sugar alternative'],
  ['gluten free flour, gf flour, gluten-free flour', 'Gluten-Free All-Purpose Flour|all-purpose', 'Gluten-Free Measure for Measure Flour|measure for measure', 'Gluten-Free Bread Flour|bread flour', 'Gluten-Free Pizza Flour|pizza flour'],
  ['gluten-free sourdough starter, gluten free sourdough starter, gluten-free starter, gluten free starter, gf starter, gf sourdough starter', 'Gluten-Free sourdough starter (made with Gluten-Free Measure for Measure Flour)|made with measure for measure flour', 'Gluten-Free sourdough starter (made with Gluten-Free Bread Flour)|made with bread flour'],
  ['wheat', 'Whole Wheat Flour (Premium 100%)|whole wheat flour', 'Wheat berries (red)|wheat berries', 'Wheat bran|bran', 'Wheat germ|germ', 'Cracked wheat|cracked wheat'],
  ['bran', 'Wheat bran|wheat bran', 'Oat bran|oat bran', 'Bran cereal|bran cereal'],
  ['cornmeal, corn meal', 'Cornmeal (yellow, Quaker)|regular yellow', 'Cornmeal (whole)|whole grain'],
  ['starch', 'Cornstarch|corn', 'Potato starch|potato', 'Tapioca starch or flour|tapioca', 'Arrowroot (starch)|arrowroot'],
  ['tapioca', 'Tapioca (quick cooking)|quick-cooking pearls', 'Tapioca starch or flour|starch or flour'],
  ['buckwheat', 'Buckwheat (whole)|whole', 'Buckwheat Flour|flour'],
  ['barley', 'Barley (pearled)|pearled', 'Barley flakes|flakes', 'Barley flour|flour'],
  ['flax', 'Flaxseed|whole seeds', 'Flax meal|ground'],
  ['instant potato, instant mashed potato', 'Dried potato flakes (instant mashed potatoes)|dry flakes', 'Mashed potatoes|made up'],
  ['breadcrumb, bread crumb', 'Breadcrumbs (dried)|dried', 'Breadcrumbs (fresh)|fresh', 'Breadcrumbs (Japanese Panko)|panko'],
  ['crumb', 'Breadcrumbs (dried)|dried bread', 'Graham cracker crumbs (store-bought or crushed from whole)|graham cracker', 'Cookie crumbs|cookie', 'Breadcrumbs (Japanese Panko)|panko'],
  ['marshmallow spread', 'Marshmallow spread, store-bought|store-bought', 'Marshmallow spread, homemade|homemade'],
  ['cheese', 'Cheese (grated cheddar, jack, mozzarella, or Swiss)|grated cheddar or similar', 'Cheese (grated Parmesan)|grated Parmesan', 'Cream cheese|cream cheese', 'Cheese (Ricotta)|ricotta', 'Cottage cheese|cottage cheese'],
  ['grated cheese', 'Cheese (grated cheddar, jack, mozzarella, or Swiss)|cheddar or similar', 'Cheese (grated Parmesan)|Parmesan'],
  ['baking', 'Baking powder|baking powder', 'Baking soda|baking soda'],
  ['leavening, raising agent, leavener', 'Baking powder|baking powder', 'Baking soda|baking soda', 'Yeast (instant)|yeast'],
  ['malt', 'Malted Milk Powder|malted milk powder', 'Malt syrup|malt syrup', 'Non-Diastatic Malt Powder|non-diastatic malt powder'],
  ['malt extract', 'Malt syrup|syrup', 'Non-Diastatic Malt Powder|dry powder'],
  ['maple', 'Maple syrup|syrup', 'Maple sugar|sugar', 'Maple Cream|cream'],
  ['lemon', 'Lemon juice|juice', 'Candied Lemon Peel|candied peel', 'Lemon Curd|curd'],
  ['candied peel, candied citrus peel, mixed peel, citrus peel', 'Candied Orange Peel|orange', 'Candied Lemon Peel|lemon'],
  ['candied fruit, glace fruit', 'Fruitcake Fruit Blend|fruitcake blend', 'Cherries (candied)|cherries', 'Candied Orange Peel|orange peel', 'Candied Lemon Peel|lemon peel'],
  ['dried fruit, mixed dried fruit', "Baker's Fruit Blend|mixed", 'Raisins (loose)|raisins', 'Cranberries (dried)|cranberries', 'Cherries (dried)|cherries'],
  ['fruit blend, mixed fruit', "Baker's Fruit Blend|baker's blend", 'Fruitcake Fruit Blend|fruitcake blend', 'Tropical Fruit Blend|tropical', 'Yuletide Cheer Fruit Blend|Yuletide'],
  ['seed', 'Sesame seeds|sesame', 'Poppy seeds|poppy', 'Sunflower seeds|sunflower', 'Chia seeds|chia', 'Pumpkin seeds|pumpkin'],
  ['caramel', 'Caramel (14-16 individual pieces, 1" squares)|soft squares', 'Caramel bits (chopped Heath or toffee)|bits', 'Dulce de leche|dulce de leche'],
  ['bread topping', 'Artisan Bread Topping|artisan', 'The Works Bread Topping|The Works'],
  ['sauce', 'Marinara/pasta sauce|pasta', 'Pizza sauce|pizza'],
]
const names = new Set(ingredients.map(i => i.name))
const seen = new Set()
const table = T.map(([terms, ...opts]) => ({
  terms: terms.split(', ').map(t => { if (seen.has(t)) throw new Error(`listed twice: ${t}`); seen.add(t); return t }),
  options: opts.map(o => {
    const [ingredient, label] = o.split('|')
    if (!names.has(ingredient) || !label) throw new Error(`bad option: ${o}`)
    return { ingredient, label }
  }),
}))
writeFileSync(`${ROOT}/data/ambiguous.json`, '[\n' + table.map(r => ' ' + JSON.stringify(r)).join(',\n') + '\n]\n')
console.log(`${table.length} groups, ${seen.size} terms`)
