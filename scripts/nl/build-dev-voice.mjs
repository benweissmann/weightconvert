// Builds data/nl/dev-voice.jsonl: a small hand-written development set of
// voice-style inputs used while writing parser rules. It is NOT a test set:
// rules were tuned against it, so report it only as "dev".
import { writeFileSync } from 'fs';
import { resolve } from 'path';
import { gramsFor, ROOT } from './label.mjs';

const S = 'Sugar (granulated white)', BS = 'Brown sugar (dark or light, packed)', AP = 'All-Purpose Flour';
const rows = [
  ['two cups of brown -- wait no white sugar', 2, 'cup', S, 'self-correction'],
  ['two cups of brown wait no white sugar', 2, 'cup', S, 'self-correction'],
  ['a cup of sugar, actually make that two', 2, 'cup', S, 'self-correction'],
  ['three tablespoons, sorry, teaspoons of salt', 3, 'teaspoon', 'Salt (table)', 'self-correction'],
  ['one cup white sugar I mean brown sugar', 1, 'cup', BS, 'self-correction'],
  ['half a cup of butter no wait a whole cup', 1, 'cup', 'Butter', 'self-correction'],
  ['two teaspoons baking soda scratch that baking powder', 2, 'teaspoon', 'Baking powder', 'self-correction'],
  ['a cup, no, two cups of flour', 2, 'cup', AP, 'self-correction'],
  ['um about a cup and a half of flour', 1.5, 'cup', AP, 'filler,compound-quantity'],
  ['uh so like a cup of flour I guess', 1, 'cup', AP, 'filler'],
  ['two and a half cups bread flour', 2.5, 'cup', 'Artisan Bread Flour', 'compound-quantity'],
  ['one and three quarters cups of milk', 1.75, 'cup', 'Milk (fresh)', 'compound-quantity'],
  ['1 cup flour plus 2 tablespoons', 1.125, 'cup', AP, 'compound-quantity'],
  ['one cup plus two tablespoons of sugar', 1.125, 'cup', S, 'compound-quantity'],
  ['a heaping tablespoon of cocoa', 1, 'tablespoon', 'Cocoa (unsweetened)', 'filler'],
  ['too cups flower', 2, 'cup', AP, 'asr-noise'],
  ['for tablespoons of butter', 4, 'tablespoon', 'Butter', 'asr-noise'],
  ['three tea spoons vanilla', 3, 'teaspoon', 'Vanilla Extract', 'asr-noise'],
  ['have a cup of honey', 0.5, 'cup', 'Honey', 'asr-noise'],
  ['a quart her cup of oil', 0.25, 'cup', 'Vegetable oil', 'asr-noise'],
  ['how much does a cup of flour weigh', 1, 'cup', AP, 'conversational'],
  ['I need 3/4 cup butter for this recipe', 0.75, 'cup', 'Butter', 'conversational'],
  ['the recipe calls for two cups of rolled oats', 2, 'cup', 'Oats (old-fashioned or quick-cooking)', 'conversational'],
  ['Two cups all purpose flour period', 2, 'cup', AP, 'voice'],
  ['flour, two cups', 2, 'cup', AP, 'reorder'],
  ['half a cup of chocolate chips', 0.5, 'cup', 'Chocolate Chips', 'voice'],
  ['three quarters of a cup of brown sugar', 0.75, 'cup', BS, 'voice'],
  ['a quarter teaspoon of salt', 0.25, 'teaspoon', 'Salt (table)', 'voice'],
  ['twenty five grams of butter', 25, 'gram', 'Butter', 'voice'],
  ['a couple tablespoons of honey', 2, 'tablespoon', 'Honey', 'voice'],
  ['two eggs', 2, null, 'Egg (fresh)', 'voice'],
  ['two cups of unobtanium', null, null, null, 'out-of-db'],
  ['a pinch of love', null, null, null, 'out-of-db'],
];
const out = rows.map(([input, quantity, unit, ingredient, tags], i) => ({
  id: `dev-voice-${i}`, input, quantity, unit, ingredient,
  grams: gramsFor({ ingredient, quantity, unit }), tags: tags.split(','), source: 'human', split: 'dev',
}));
writeFileSync(resolve(ROOT, 'data/nl/dev-voice.jsonl'), out.map(o => JSON.stringify(o)).join('\n') + '\n');
console.log(`wrote ${out.length} rows`);
