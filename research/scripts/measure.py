"""Parse household measure text into (kind, qty, unit, size)."""
import re
from fractions import Fraction

VOL_UNITS = {
    'cup': 'cup', 'cups': 'cup', 'c': 'cup',
    'tbsp': 'tbsp', 'tablespoon': 'tbsp', 'tablespoons': 'tbsp', 'tbs': 'tbsp', 'tbl': 'tbsp',
    'tsp': 'tsp', 'teaspoon': 'tsp', 'teaspoons': 'tsp',
    'fl oz': 'floz', 'fluid ounce': 'floz', 'fluid ounces': 'floz', 'fl. oz': 'floz', 'fl.oz': 'floz',
    'ml': 'ml', 'milliliter': 'ml', 'millilitre': 'ml', 'milliliters': 'ml', 'millilitres': 'ml',
    'l': 'l', 'liter': 'l', 'litre': 'l', 'pint': 'pint', 'pt': 'pint', 'quart': 'quart', 'qt': 'quart',
}
SIZES = ['extra large', 'extra-large', 'jumbo', 'large', 'medium', 'small', 'peewee']
ML = {
    'us': {'cup': 236.588, 'tbsp': 14.787, 'tsp': 4.929, 'floz': 29.574, 'pint': 473.176, 'quart': 946.353},
    'label': {'cup': 240.0, 'tbsp': 15.0, 'tsp': 5.0, 'floz': 30.0, 'pint': 480.0, 'quart': 960.0},
    'metric': {'cup': 250.0, 'tbsp': 15.0, 'tsp': 5.0},
    'au': {'cup': 250.0, 'tbsp': 20.0, 'tsp': 5.0},
    'uk': {'floz': 28.413, 'cup': 284.13, 'tbsp': 15.0, 'tsp': 5.0, 'pint': 568.26},
}

def to_ml(qty, unit, system):
    if qty is None: return None
    if unit == 'ml': return qty
    if unit == 'l': return qty * 1000
    t = ML.get(system, {})
    return qty * t[unit] if unit in t else None

UNICODE_FR = {'½': ' 1/2', '¼': ' 1/4', '¾': ' 3/4', '⅓': ' 1/3', '⅔': ' 2/3', '⅛': ' 1/8', '⅜': ' 3/8', '⅝': ' 5/8', '⅞': ' 7/8'}

def parse_qty(s):
    s = s.strip()
    for k, v in UNICODE_FR.items(): s = s.replace(k, v)
    s = s.strip()
    m = re.match(r'^(\d+)\s+(\d+)/(\d+)', s)
    if m: return int(m[1]) + Fraction(int(m[2]), int(m[3])), s[m.end():]
    m = re.match(r'^(\d+)/(\d+)', s)
    if m: return Fraction(int(m[1]), int(m[2])), s[m.end():]
    m = re.match(r'^(\d+(?:\.\d+)?)', s)
    if m: return float(m[1]), s[m.end():]
    return None, s

def parse_volume(text, default_qty=None):
    """Return (qty, unit, rest) or None. Requires the unit as first word after qty."""
    t = text.lower().strip()
    q, rest = parse_qty(t)
    if q is None:
        if default_qty is None: return None
        q, rest = default_qty, t
    rest = rest.strip().lstrip('-').strip()
    for name in sorted(VOL_UNITS, key=len, reverse=True):
        if re.match(r'^' + re.escape(name) + r'\b\.?', rest):
            return float(q), VOL_UNITS[name], rest[len(name):].strip()
    return None

def parse_size(text):
    t = text.lower()
    for s in SIZES:
        if re.search(r'\b' + s + r'\b', t):
            return 'extra large' if s == 'extra-large' else s
    return None
