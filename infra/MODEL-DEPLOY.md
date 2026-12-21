# Shipping the encoder model

Users load the model from S3 (the `VITE_MODEL_BASE_URL` location), never from GitHub.
GitHub releases are the record of what shipped.

1. **Release.** Package the folder and attach it to a release tagged `model-<version>`:
   `scripts/package-model.sh models/encoder/<version> <version>` gives
   `encoder-<version>.tar.gz` and `encoder-<version>.sha256`.
2. **Publish.** Run the *Publish model to S3* workflow (Actions tab) with the version.
   It checks the checksum, assumes an AWS role through GitHub OIDC (15-minute
   credentials, nothing stored in GitHub), and uploads to
   `<MODEL_S3_URI>/encoder/<version>/`. It refuses to overwrite a version.
3. **Point the app at it.** `ENCODER_VERSION` in `src/config.js` names the folder.
   The model stays off until the repository variable `VITE_MODEL_ENABLED` is `true`
   (or a visitor adds `?model=1`).

## One-time setup in the production AWS account (owner)

- IAM identity provider for `token.actions.githubusercontent.com` (audience `sts.amazonaws.com`), if not there yet.
- A GitHub environment `model-publish` in this repository, with you as required reviewer.
- A role, e.g. `weightconvert-model-publisher`, trusted only by that environment of this repository:

```json
{"Effect": "Allow", "Principal": {"Federated": "arn:aws:iam::<account>:oidc-provider/token.actions.githubusercontent.com"},
 "Action": "sts:AssumeRoleWithWebIdentity",
 "Condition": {"StringEquals": {"token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
   "token.actions.githubusercontent.com:sub": "repo:benweissmann/weightconvert:environment:model-publish"}}}
```

- Its only permissions: `s3:PutObject` and `s3:GetObject` on `arn:aws:s3:::<bucket>/<prefix>/encoder/*`,
  and `s3:ListBucket` on the bucket with an `s3:prefix` condition of `<prefix>/encoder/*`.
  Uploads use S3 conditional writes (`If-None-Match: *`), so an existing version is never
  overwritten. Bucket versioning adds a second safety net.
- The checksum file comes from the same release, so it catches a corrupted download, not a
  tampered release: only people who can publish releases should have write access to the repo.
- The bucket (or its CDN) must allow `GET` from the site's origin (CORS), as it already does for the data files.
- Repository variables: `AWS_MODEL_ROLE_ARN`, `MODEL_S3_URI` (`s3://<bucket>/<prefix>`), `AWS_REGION`.
