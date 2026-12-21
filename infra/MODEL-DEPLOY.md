# Shipping the encoder model

Users load the model from the asset bucket through CloudFront (the site's
`VITE_MODEL_BASE_URL` repository variable is `https://convert-assets.fuzzy.codes/dist-v1/model`):
`https://convert-assets.fuzzy.codes/dist-v1/model/encoder/<version>/`
(S3 `convert-assets-fuzzy-codes`, key prefix `dist-v1/model/encoder/`). GitHub
releases are the record of what shipped; browsers never download from GitHub.

1. **Release.** Package the model folder and attach it to a release tagged `model-<version>`:
   `scripts/package-model.sh models/encoder/<version> <version>` gives
   `encoder-<version>.tar.gz` and `encoder-<version>.sha256`.
   Do this **before** step 2: the site and the publish run start on the same push,
   so the release must already exist or the site points at a version that isn't there.
2. **Point the app at it.** Set `ENCODER_VERSION` in `src/config.js` and merge to `main`.
3. **Publish (automatic).** On that push, `.github/workflows/publish-model.yml` checks
   the checksum and archive, assumes `github-weightconvert` through GitHub OIDC
   (15-minute credentials, nothing stored in GitHub), uploads the four files, and
   invalidates that path on CloudFront. A version already on S3 is skipped, never
   rewritten. Its last step checks that the CDN serves `model.onnx` with a CORS header.
   It can also be run by hand (Actions tab) on `main`.
4. **Turn it on.** The model stays off until the repository variable
   `VITE_MODEL_ENABLED` is `true` (or a visitor adds `?model=1`).

## AWS side (set up by the owner)

- Role `github-weightconvert` trusts only `repo:benweissmann/weightconvert:ref:refs/heads/main`,
  so only runs on `main` can publish, and the job must not set `environment:`.
- It may list the bucket, put objects under `dist-v*/`, and invalidate the one distribution.
  It cannot read or delete objects.
- The first run prints the OIDC `sub` claim, to confirm it matches the trust policy.
