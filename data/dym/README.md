# "Did you mean" lines

Synthetic lines for `src/suggest.js`, written in a Claude session (no recordings, no user data).

- `briefs/` ten writers' briefs (persona, 100 lines each); `out/w-*.jsonl` what they wrote with their own labels. Prompt: `scripts/nl/prompts/dym-write.md`. Writers saw the ingredient list and nothing else of the app.
- `blind/` a second model labelled every line without seeing the writer's label (`dym-label.md`).
- `dev.jsonl`, `test.jsonl` lines both agree on, split by brief; `disputed.jsonl` the rest. Rebuild with `node scripts/nl/dym-merge.mjs`.

`dev.jsonl` is for tuning. `test.jsonl` is held out: score it, don't read it or tune on it. `data/ambiguous.json` was written before any line was opened; entries marked with `=` and a few words (sesame, sunflower, cacao, rye, maize, porridge, potato powder) were added after reading dev, and coarse and flaky salt after code review. Lines that also occur in dev are left out of test.

Some ambiguous lines are ambiguous in the amount ("2 8 oz cream cheese"). `src/suggest.js` does not ask about those yet; the score lists them apart, as "which amount".

    node scripts/nl/dym-eval.mjs data/dym/dev.jsonl <model dir | none> --list

To refit the correction weights (after a parser or model change) see `scripts/nl/dym-fit.py`.
