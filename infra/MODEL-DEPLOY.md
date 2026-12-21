# Shipping the encoder model

Users load the model from the asset bucket through CloudFront:
`https://convert-assets.fuzzy.codes/dist-v1/model/encoder/<version>/` (the site's
`VITE_MODEL_BASE_URL` repository variable is `https://convert-assets.fuzzy.codes/dist-v1/model`).
No step needs a person.

1. **Stage.** `scripts/stage-model.sh models/encoder/<version> <version>` pushes main plus
   the four model files to the branch `model-staging/<version>`.
   `.github/workflows/stage-model.yml` packages them, creates the GitHub release
   `model-<version>` (tagged on main), deletes the branch, and starts a deploy (so a
   version bump merged earlier goes live). Staging an existing version name fails:
   releases are immutable. Model files are never merged into main, so clones don't grow;
   the unreferenced staging commit may linger on GitHub until it is collected. Don't open
   a pull request from a staging branch. GitHub refuses files over 100 MB in a push.
2. **Switch.** Set `ENCODER_VERSION` in `src/config.js` and merge to main.
3. **Publish (in the deploy workflow, before the site build).** The `publish-model` job
   assumes the `github-weightconvert` role through GitHub OIDC (15-minute credentials,
   nothing stored), skips the upload if the version is already on S3, otherwise downloads
   the release, checks its checksum and contents, uploads the four files (`model.onnx`
   last) and invalidates that path on CloudFront. It then checks the CDN serves
   `model.onnx` with a CORS header for `https://convert.fuzzy.codes`. While the model is
   on, a failure here stops the site deploy, so the site never
   points at a missing model; while it is off, the site deploys anyway.
4. **Clean up.** The same job keeps the release of the current version, the one before
   it by creation date (rollback) and any newer staged ones, and deletes older `model-*`
   releases and tags. Pruning never blocks the deploy. A pruned version can still be
   rolled back to while its files are on S3 (the upload is skipped).
   The role cannot delete from S3, so old model folders stay in the bucket (~45 MB each).
5. **On by default.** The deploy builds with the model on. Setting the repository variable
   `VITE_MODEL_ENABLED` to exactly `false` switches it off (and stops publishing from blocking deploys).

## AWS side (set up by the owner)

- Role `github-weightconvert` trusts only `repo:benweissmann/weightconvert:ref:refs/heads/main`,
  so only runs on main can publish, and the job must not set `environment:`.
- It may list the bucket, put objects under `dist-v*/`, and invalidate the one distribution.
  It cannot read or delete objects. The publish job prints the OIDC `sub` claim.
