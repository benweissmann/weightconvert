# Deployment

Every push to `main` runs `.github/workflows/deploy.yml`: it publishes the model if its version is new, builds the site and deploys it to GitHub Pages at `convert.fuzzy.codes`.

## Data files

`src/main.js` imports `ingredients.json`, `units.json` and `aliases.json`, so they are built into the site's JavaScript. Merging a data change to `main` publishes it.

`scripts/check-site-data.mjs` compares a build or a live URL with `data/`. The workflow runs it on the build before deploying and on `https://convert.fuzzy.codes` afterwards. A mismatch fails the run.

## Model files

These are too big for the site bundle. The workflow uploads `model.onnx`, `tokenizer.json`, `tokenizer_config.json` and `labels.json` to the S3 bucket `convert-assets-fuzzy-codes`, and CloudFront serves them at `https://convert-assets.fuzzy.codes/dist-v1/model/encoder/<version>/`. See [infra/MODEL-DEPLOY.md](../infra/MODEL-DEPLOY.md).

## Repository settings

Under Settings → Secrets and variables → Actions → Variables:

| Name | Value |
|---|---|
| `VITE_MODEL_BASE_URL` | `https://convert-assets.fuzzy.codes/dist-v1/model` |
| `VITE_MODEL_ENABLED` | Unset. `false` switches the model off. |

Under Settings → Pages, the source is GitHub Actions and the custom domain is `convert.fuzzy.codes`, a CNAME to `benweissmann.github.io`.

The CDN must allow CORS from `https://convert.fuzzy.codes` and `http://localhost:5173`.

## Local production build

```bash
pnpm build && pnpm preview
```

Without `VITE_MODEL_BASE_URL`, the build copies any local model into `dist/`.
