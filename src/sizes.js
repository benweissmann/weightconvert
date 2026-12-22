// Egg sizes ("3 jumbo eggs", "2 xl egg whites").
//
// The per-item egg rows in ingredients.json weigh a large egg (King Arthur: 50 g whole, 32.5 g white, 14 g yolk).
// USDA SR Legacy gives the whole egg, without shell, for the other US sizes (data/count-units.json). A size scales
// the row by the whole-egg ratio to large; for whole eggs that is the USDA weight itself (USDA large = 50 g), for
// whites and yolks it is an estimate (no US source gives them by size).
import countUnits from '../data/count-units.json' with { type: 'json' }

const LARGE_EGG_G = 50;
const usda = id => countUnits.find(r => r.id === id)?.gramsEach ?? null;
const WHOLE_BY_SIZE = {
  jumbo: usda('egg-whole-jumbo'),
  'extra large': usda('egg-whole-extra-large'),
  large: LARGE_EGG_G,
  medium: usda('egg-whole-medium'),
  small: usda('egg-whole-small'),
};

// Rows a size applies to: one egg, or its white or yolk.
const SIZED_ROWS = new Set(['Egg (fresh)', 'Egg white (fresh)', 'Egg yolk (fresh)']);

// Every way of writing "extra large" becomes the one token "xl", so the parser reads it as a single size word.
// A spaced "x" right after a number is a multiplier ("2 x large eggs"), not "extra".
const XL_RE = /\bextra[\s-]?(?:large|lg)\b\.?|\bx-?(?:large|lg)\b\.?|(?<![\d½¼¾⅓⅔⅛]\s*)\bx\s+(?:large|lg)\b\.?|\bx-?l\b\.?/gi;
export const normalizeSizes = text => text.replace(XL_RE, 'xl');

const SIZE_WORDS = {
  jumbo: 'jumbo', xl: 'extra large', large: 'large', lg: 'large', medium: 'medium', med: 'medium', small: 'small', sm: 'small',
};
const SIZE = Object.keys(SIZE_WORDS).join('|');
// words that may sit between the size and "egg" ("2 jumbo fresh eggs", "3 large organic egg whites")
const BETWEEN = '(?:(?:fresh|whole|organic|free[\\s-]range|cage[\\s-]free|pasture[\\s-]raised|brown|raw|cold|chilled|room[\\s-]temperature|grade[\\s-]a{1,2})\\s+)*';
const BEFORE_RE = new RegExp(`\\b(${SIZE})\\b\\.?\\s+${BETWEEN}eggs?\\b`, 'gi');
// after the egg only when the size ends the phrase ("2 eggs, jumbo", "1 egg (sm)"), not "2 eggs, small pinch salt"
const AFTER_RE = new RegExp(`\\beggs?(?:\\s+(?:whites?|yolks?))?\\s*[,(]?\\s*(${SIZE})\\b\\.?\\s*(?=[),;]|$)`, 'gi');

// The egg size written in the text, or null: a size word right in front of "egg" ("3 jumbo eggs"), else one
// ending the phrase after it ("2 eggs, jumbo"). With several, the last one written wins ("2 large, no, jumbo eggs").
export function eggSize(text) {
  const t = normalizeSizes(String(text ?? ''));
  let found = null;
  for (const m of t.matchAll(BEFORE_RE)) found = SIZE_WORDS[m[1].toLowerCase()];
  if (found) return found;
  for (const m of t.matchAll(AFTER_RE)) found = SIZE_WORDS[m[1].toLowerCase()];
  return found;
}

// Two different sizes both stuck to the same egg ("1 small extra large egg"): no size can be trusted.
const STACKED_RE = new RegExp(`\\b(${SIZE})\\b\\.?\\s+(${SIZE})\\b\\.?\\s+${BETWEEN}eggs?\\b`, 'i');
export function conflictingEggSizes(text) {
  const m = normalizeSizes(String(text ?? '')).match(STACKED_RE);
  return !!m && SIZE_WORDS[m[1].toLowerCase()] !== SIZE_WORDS[m[2].toLowerCase()];
}

// King Arthur weighs a whole head of garlic (113 g), so only heads can be counted, not cloves or just "2 garlic".
// Their number comes before any cloves: "1 head garlic, cloves separated", not "2 cloves from a head".
const GARLIC_HEAD = 'Garlic (cloves, in skin for roasting)';
const HEADS_RE = /(?:[\d½¼¾⅓⅔]|\b(?:an?|one|two|three|four|five|six|seven|eight|nine|ten|half|whole))\s+(?:(?:whole|large|medium|small|garlic)\s+)*(?:heads?|bulbs?)\b/i;
function countsHeads(text) {
  const heads = text.search(HEADS_RE), cloves = text.search(/\bcloves?\b/i);
  return heads >= 0 && (cloves < 0 || heads < cloves);
}

// Weight of one item of `row` in the size written in `text`; the row's own weight when no size applies;
// null when the sizes written contradict each other, or the text counts something else than the row weighs.
export function gramsEachFor(row, text) {
  if (!row?.perItem || !row.gramsEach) return null;
  if (SIZED_ROWS.has(row.name) && conflictingEggSizes(text)) return null;
  if (row.name === GARLIC_HEAD && !countsHeads(String(text ?? ''))) return null;
  const size = SIZED_ROWS.has(row.name) ? eggSize(text) : null;
  const whole = size ? WHOLE_BY_SIZE[size] : null;
  return whole ? row.gramsEach * whole / LARGE_EGG_G : row.gramsEach;
}
