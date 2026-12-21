"""Write reports/expansion.md from selection.json and override_candidates.json."""
import json, os
R = os.path.join(os.path.dirname(__file__), '..', 'reports')
s = json.load(open(f'{R}/selection.json')); o = json.load(open(f'{R}/override_candidates.json'))
nv = sum(v['accepted'] for v in s['volume']); nc = sum(c['accepted'] for c in s['count'])
L = ["# Ingredient expansion: verified to ±10%", "",
 "Fuzzy's rule (2026-12-20): keep the King Arthur dataset, add anything independent sources verify to within ±10%, and list candidates for overriding King Arthur.", "",
 "## Acceptance rule",
 "- Volume: at least 2 independent origin clusters (at least 1 tier 1) and every pair of origins within 10% of each other. One outlier origin may be dropped only if 3 remain.",
 "- Label data (USDA Branded, Open Food Facts, manufacturer Nutrition Facts) is one origin, and counts only when the typical serving is at least 5 g (whole-gram rounding finer than ±10%).",
 "- Copy handling: CNF/AUSNUT/FAO values that reproduce USDA within 1% join the USDA origin; sources that reproduce King Arthur on half or more of their overlap are excluded; single rows more than 15% from their own source's median are dropped as typos.",
 "- Liquids, syrups, dairy, fats and pastes are on the physical scale, with plausibility bounds for oils (0.88–0.96 g/mL) and liquid dairy and egg (0.98–1.10). Other groups are corrected to King Arthur's lighter scale; evidence files show raw and corrected values.",
 "- Count units: at least 2 independent origins with every pair within 10%. They are in data/count-units.json, not wired into the parser (Pipeline A strips size words).",
 "- Measured precision on held-out King Arthur items (5-fold cross-fitting, earlier looser rule): about 63% within ±10% of King Arthur, 81% when origins agree within ±5%. Most misses are items where King Arthur differs from every other source.", "",
 f"## Added volume entries ({nv})", "", "| Ingredient | g per cup | g/mL | origins (raw g/mL) | pairwise spread | scale |", "|---|---|---|---|---|---|"]
for v in s['volume']:
    if v['accepted']:
        L.append(f"| {v['name']} | {round(v['gpml'] * 236.588)} | {v['gpml']} | {', '.join(f'{k} {x}' for k, x in v['raw_clusters'].items())} | {v['spread_pct']}% | {v['scale']} |")
L += ["", f"## Count units ({nc}, in data/count-units.json)", "", "| Item | grams each | origins |", "|---|---|---|"]
for c in s['count']:
    if c['accepted']: L.append(f"| {c['name']} | {c['grams']} | {', '.join(f'{k} {v}' for k, v in c['clusters'].items())} |")
L += ["", "## King Arthur overrides", "",
 "Rule: at least 3 independent tier 1 origins including USDA; their 99% interval excludes King Arthur's value (widened by KA's gram rounding); gap at least 5%; no tier 1 origin within 5% of King Arthur, by raw or by bias-corrected value. Biases learned with the item removed.", ""]
for r in o:
    if r['passes']:
        L.append(f"- **{r['ka_name']}** ({r['ka_volume']}): KA {r['ka_grams']} g ({r['ka_gpml']} g/mL) vs consensus {r['consensus_gpml']} g/mL ({r['gap_pct']:+}%). Raw: {', '.join(f'{k} {v}' for k, v in r['raw_clusters'].items())}; labels {r['label']}. Applied (approved by Fuzzy 2026-12-21).")
L += ["- **Sorghum flour**: approved on 2026-12-21 but withdrawn after review. Bob's Red Mill's raw value (140 g/cup) agrees with King Arthur (138 g); only the bias-corrected value disagreed. KA kept.",
 "- **Cashews (whole), Cranberries (dried)**: no longer pass with the raw-value check; KA kept as recommended.", "",
 "Near misses (USDA plus one other tier 1 origin disagree with KA by 10% or more):", ""]
for r in sorted([r for r in o if r['near']], key=lambda r: -abs(r['gap_pct'])):
    L.append(f"- {r['ka_name']}: KA {r['ka_gpml']} vs {r['consensus_gpml']} g/mL ({r['gap_pct']:+}%); raw {', '.join(f'{k} {v}' for k, v in r['raw_clusters'].items())}")
open(f'{R}/expansion.md', 'w').write('\n'.join(L) + '\n')
