# Deployment

Every push to `main` runs `.github/workflows/deploy.yml`: it publishes the model if its version is new, builds the site and deploys it to GitHub Pages at `convert.fuzzy.codes`.

Data and model files are served from the S3 bucket `convert-assets-fuzzy-codes` through CloudFront at `https://convert-assets.fuzzy.codes`:

```
dist-v1/data/                      ingredients.json, units.json, aliases.json
dist-v1/model/encoder/<version>/   model.onnx, tokenizer.json, tokenizer_config.json, labels.json
```

## Data files

**The deploy doesn't upload these.** After changing one, upload them and clear the CDN cache, or the live site keeps the old data:

```bash
aws s3 sync data/ s3://convert-assets-fuzzy-codes/dist-v1/data/ \
  --exclude "*" --include "ingredients.json" --include "units.json" --include "aliases.json"
aws cloudfront create-invalidation --distribution-id E26C1G32GXCJKP --paths '/dist-v1/data/*'
```

This needs the owner's AWS credentials (profile `Websites:AdministratorAccess`).

## Model files

The workflow publishes these. See [infra/MODEL-DEPLOY.md](../infra/MODEL-DEPLOY.md).

## Repository settings

Under Settings → Secrets and variables → Actions → Variables:

| Name | Value |
|---|---|
| `VITE_DATA_BASE_URL` | `https://convert-assets.fuzzy.codes/dist-v1` |
| `VITE_MODEL_BASE_URL` | `https://convert-assets.fuzzy.codes/dist-v1/model` |
| `VITE_MODEL_ENABLED` | Unset. `false` switches the model off. |

Under Settings → Pages, the source is GitHub Actions and the custom domain is `convert.fuzzy.codes`, a CNAME to `benweissmann.github.io`.

The CDN must allow CORS from `https://convert.fuzzy.codes` and `http://localhost:5173`.

## Local production build

```bash
pnpm build && pnpm preview
```

Without the two base URLs, the build copies `data/*.json` and any local model into `dist/`.
