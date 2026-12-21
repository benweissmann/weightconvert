# Training runbook (AWS, one L4 GPU)

Fuzzy's rules: this AWS account is for GPU training of custom models only (no Bedrock).
The total budget is $50. Everything is tagged `Project=weightconvert-ml`, and every resource is tracked in `infra/ledger.json`.
Clean up everything at the end. Never create access keys or other long-lived credentials.

## What gets created

- **S3 bucket** `weightconvert-ml-<account>-<random>`. It is private and encrypted, and objects expire after 30 days. It holds the code tarball and results.
- **IAM role and instance profile** `weightconvert-ml-instance`. EC2 can assume the role, and it can only read and write that bucket.
- **Security group** with no inbound rules. The instance is never logged into; it runs its job from user-data.
- **One spot g6.xlarge per run.** It uses the Deep Learning Base GPU AMI (Ubuntu 22.04), a 120 GB encrypted gp3 disk and IMDSv2 only.
  - It shuts itself down and terminates when the job finishes.
  - A hard `shutdown` at `--max-hours` stops it even if the job hangs.
- **Cost-allocation tag** `Project` is activated so Cost Explorer can report the tagged spend.

`launch` refuses to start if the ledger estimate plus the run's worst case (max hours at the on-demand price) would pass $50.

## Steps

The commands run from the repository root, in a session that has the AWS keys. Use boto3, not the aws CLI.

```bash
python3 -m venv /tmp/awsv && /tmp/awsv/bin/pip install -q boto3
PY=/tmp/awsv/bin/python

$PY infra/aws_ml.py setup
$PY infra/aws_ml.py launch --job train/jobs/smoke.sh --max-hours 0.75     # ~10 min sanity check
$PY infra/aws_ml.py status            # repeat until the instance is terminated
$PY infra/aws_ml.py fetch --run <run-id>
cat train/runs/<run-id>/job.log       # expect "cuda True NVIDIA L4" and two summaries

$PY infra/aws_ml.py launch --job train/jobs/all.sh --max-hours 3          # full bake-off
$PY infra/aws_ml.py status
$PY infra/aws_ml.py fetch --run <run-id>
```

To score a candidate on the held-out set, run:

```bash
node scripts/nl/eval-nl.mjs data/nl/test-synth.jsonl --preds train/runs/<run-id>/out/<candidate>/preds-test.jsonl
```

Commit `infra/ledger.json` after every command that changes it.

Keep the bucket until the router work has what it needs: the calibration predictions and the encoder ONNX files. Then run:

```bash
$PY infra/aws_ml.py teardown
$PY infra/aws_ml.py status            # spend estimate + Cost Explorer figure for the report
```

If teardown lists tagged resources that remain, run it again an hour later. The tagging API lags behind.

## If something goes wrong

**Spot capacity.** `launch` tries each zone in turn. If none has capacity, use `--on-demand` (about $0.80 an hour for a g6.xlarge).

**The job fails.** `job.log` is uploaded every 2 minutes to `s3://<bucket>/runs/<run-id>/job.log`. `fetch` downloads it.

**The instance won't die.** `teardown` terminates every tagged instance. A single instance can also be terminated by id with the EC2 API.
