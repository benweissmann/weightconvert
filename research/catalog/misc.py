ENTRIES = [
    dict(id='mayonnaise', name='Mayonnaise', category='other', kind='volume', ka='Mayonnaise',
         all=[r'mayonnaise'], any=[r'^mayonnaise$', r'^mayonnaise, regular$', r'^salad dressing, mayonnaise, regular$', r'^mayonnaise, made with', r'^mayonnaise dressing, no cholesterol$'],
         none=[r'light|low|reduced|fat free|salad|imitation|tofu|vegan'], note='Regular full-fat mayonnaise'),
    dict(id='ka-artisan-bread-topping', name='Artisan Bread Topping', category='other', kind='volume', ka='Artisan Bread Topping', all=[r'^$']),
    dict(id='ka-everything-bagel-topping', name='Everything Bagel Topping', category='other', kind='volume', ka='Everything Bagel Topping', all=[r'^$']),
    dict(id='ka-the-works-bread-topping', name='The Works Bread Topping', category='other', kind='volume', ka='The Works Bread Topping', all=[r'^$']),
]
