# Deployment

The app deploys to **GitHub Pages** at `convert.fuzzy.codes` on every push to `main`.  
The ingredient data (`data/ingredients.json`, `units.json`, `aliases.json`, `count-units.json`) is built
into the site's JavaScript, so merging a data change to `main` is all it takes to publish it, and the page
and its data can't come from different commits. The workflow checks the data in the build before it
deploys (`scripts/check-site-data.mjs dist`) and in the live site afterwards, and fails if either
differs from `data/`.

Model files are served from **S3 behind CloudFront** at `convert-assets.fuzzy.codes`.

## Asset layout

The bucket is `convert-assets-fuzzy-codes`, reachable through CloudFront at
`https://convert-assets.fuzzy.codes`.

The current deployed prefix is `dist-v1/`:

```
dist-v1/
  data/                    ← unused since the data moved into the site
  model/
    resolve/main/          ← web-llm requires this path prefix
      mlc-chat-config.json
      tokenizer.json
      tokenizer_config.json
      params_shard_0.bin … params_shard_N.bin
      tensor-cache.json
```

> **Why `resolve/main/`?** web-llm's internal `cleanModelUrl` appends `resolve/main/` to any
> URL that doesn't already contain it (originally designed for HuggingFace repos).
> We include it in `VITE_MODEL_BASE_URL` so the path passes through unchanged, which
> means the files on S3 must also live under that prefix.

Upload model files after re-running conversion (see [FINETUNE.md](FINETUNE.md)):
```bash
aws s3 sync finetune/mlc-model/ s3://convert-assets-fuzzy-codes/dist-v1/model/resolve/main/ \
  --profile Websites:AdministratorAccess
```

After uploading, invalidate the CloudFront cache or the old files keep serving
for up to a day:

```bash
aws cloudfront create-invalidation --distribution-id <id> --paths '/dist-v1/*' \
  --profile Websites:AdministratorAccess
```

## CORS

The following domains must be permitted via CORS:

```
https://convert.fuzzy.codes
http://localhost:5173
```

## GitHub repo configuration

Repo: **github.com/benweissmann/weightconvert**

### 1. Enable GitHub Pages

Settings → Pages → Source: **GitHub Actions**

No branch/folder needed — the workflow handles publishing.

### 2. Set the custom domain

Settings → Pages → Custom domain: `convert.fuzzy.codes`  
Enable **Enforce HTTPS** once the cert provisions.

Add a CNAME record at your DNS provider:
```
convert.fuzzy.codes  CNAME  benweissmann.github.io
```

### 3. Repository variables (Settings → Secrets and variables → Actions → Variables)

| Name | Value |
|---|---|
| `VITE_MODEL_BASE_URL` | `https://convert-assets.fuzzy.codes/dist-v1/model` |

Note: `VITE_MODEL_BASE_URL` points at the `model/` subdirectory. The encoder loads from `<VITE_MODEL_BASE_URL>/encoder/<ENCODER_VERSION>/`, which the `publish-model` job in `.github/workflows/deploy.yml` fills from the GitHub release (see `infra/MODEL-DEPLOY.md`). The deploy workflow builds with the model on; set the repository variable `VITE_MODEL_ENABLED` to exactly `false` to switch it off.

These are repository **variables** (not secrets) — they're not sensitive.

### 4. Allow Pages deployment in Actions

Settings → Actions → General → Workflow permissions:  
Select **Read and write permissions** (or at minimum allow the `pages: write` permission).

## Deploying a new model version

1. Retrain and convert: `bash finetune/convert_to_mlc.sh`
2. Upload to a new prefix, e.g. `dist-v2/model/`
3. Update `VITE_MODEL_BASE_URL` in repo variables to point at the new prefix
4. Push any change to `main` to trigger a rebuild, or use **workflow_dispatch**

## Local build preview

```bash
pnpm build
pnpm preview
```

The preview server won't serve model files from S3 — run `pnpm dev` for local development.
