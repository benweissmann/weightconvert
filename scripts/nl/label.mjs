// Shared labelling helpers: compute grams for a label from the database.
import { readFileSync } from 'fs';
import { dirname, resolve } from 'path';
import { fileURLToPath } from 'url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const ingredients = JSON.parse(readFileSync(resolve(ROOT, 'data/ingredients.json'), 'utf8'));
export const units = JSON.parse(readFileSync(resolve(ROOT, 'data/units.json'), 'utf8'));
export const aliases = JSON.parse(readFileSync(resolve(ROOT, 'data/aliases.json'), 'utf8'));
export const byName = new Map(ingredients.map(i => [i.name, i]));
export const CANONICAL_UNITS = [...new Set(Object.values(units.lookup).map(u => u.canonical))];
export { ROOT };

export function unitInfo(canonical) {
  return Object.values(units.lookup).find(u => u.canonical === canonical) ?? null;
}

// grams for {ingredient, quantity, unit}; unit null = count of per-item ingredient
export function gramsFor({ ingredient, quantity, unit }) {
  if (ingredient == null || quantity == null) return null;
  const ing = byName.get(ingredient);
  if (!ing) throw new Error(`unknown ingredient: ${ingredient}`);
  if (unit == null || unit === 'each') return ing.perItem ? round(quantity * ing.gramsEach) : null;
  const u = unitInfo(unit);
  if (!u) throw new Error(`unknown unit: ${unit}`);
  if (u.massG) return round(quantity * u.massG);
  if (u.ml && ing.gPerMl) return round(quantity * u.ml * ing.gPerMl);
  return null;
}
const round = x => Math.round(x * 100) / 100;
