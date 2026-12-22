// Ordinary food and kitchen words that no database entry is about. Spelt right, such a word means the line names a
// food we do not have ("peanut brittle", "blackberries"), so it is never "corrected" into one of ours.
// Written from general knowledge of a US kitchen, by group; add to it freely.
export const OTHER_FOODS = new Set(`
blackberry elderberry gooseberry boysenberry mulberry huckleberry lingonberry grape grapefruit melon watermelon cantaloupe honeydew kiwi mango
papaya persimmon plum pluot pomegranate quince tamarind lychee nectarine clementine tangerine mandarin fig guanabana jackfruit plantain avocado
artichoke arugula asparagus aubergine beet beetroot bok broccoli cabbage cauliflower chard chayote collard courgette cress cucumber eggplant endive
fennel jicama kale kohlrabi kraut sauerkraut lettuce okra parsnip pea peas radish rutabaga seaweed nori spinach squash sprout swede turnip yam
bean beans lentil dal edamame hummus tofu tempeh seitan falafel
beef bacon chicken chorizo duck fish ham lamb meat pepperoni pork prosciutto salami salmon sausage shrimp steak suet tuna turkey anchovy crab
broth stock soup stew gravy bouillon ketchup mustard relish salsa sriracha tabasco vinegar wine beer rum brandy whiskey vodka kahlua kombucha
soda cola juice tea coffee eggnog lemonade water smoothie
allspice anise basil bay cardamom cayenne cilantro cinnamon clove coriander cumin curry dill ginger horseradish lavender lemongrass mace marjoram
mint miso nutmeg oregano paprika parsley pepper rosemary saffron sage sumac tarragon thyme turmeric vanilla wasabi masala za'atar maldon
bagel baguette biscuit bread brioche brownie cake cracker crouton croissant muffin naan noodle pancake pasta pie pita pretzel ramen roll spaghetti
toast tortilla waffle wafer cube cubes crust dough batter
brittle candy custard fondant frosting icing fudge gelatin gelatine gum jello jelly licorice marshmallow meringue mousse nougat popsicle pudding
praline sherbet sorbet sprinkles syrup truffle ganache extract zest rind tartar
brie camembert cheddar gouda halloumi paneer provolone kefir quark whey whipped whip clotted
smoked roasted fried pickled stuffed barbecue bbq dressing marinade seasoning spice rub dip spread
bran couscous farro hominy kasha orzo risotto sago vermicelli wild
aloe dog cat baby protein collagen creatine psyllium
`.trim().split(/\s+/))
