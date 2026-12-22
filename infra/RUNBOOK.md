# Training on AWS

`infra/aws_ml.py` rents one GPU (an L4 on a spot g6.xlarge), runs a job from `train/jobs/` and shuts the machine down. A run takes about 15 to 45 minutes and costs well under a dollar.

Rules for this AWS account:

- GPU training only. No Bedrock.
- The total budget is $50. `launch` refuses a run whose worst case would pass it. $2.29 was spent by December 2026.
- Everything is tagged `Project=weightconvert-ml` and recorded in `infra/ledger.json`. Commit the ledger after every command that changes it.
- No access keys or other long-lived credentials.
- Tear everything down afterwards. Nothing is running now.

## Steps

Run from the repository root with AWS credentials in the environment.

```bash
python3 -m venv /tmp/awsv && /tmp/awsv/bin/pip install -q boto3
PY=/tmp/awsv/bin/python

$PY infra/aws_ml.py setup                                                 # bucket, role, security group
$PY infra/aws_ml.py launch --job train/jobs/smoke.sh --max-hours 0.75     # about 10 minutes
$PY infra/aws_ml.py status                                                # until the instance is terminated
$PY infra/aws_ml.py fetch --run <run-id>                                  # into train/runs/<run-id>/

$PY infra/aws_ml.py launch --job train/jobs/enc32.sh --max-hours 1
$PY infra/aws_ml.py status
$PY infra/aws_ml.py fetch --run <run-id>

$PY infra/aws_ml.py teardown
```

The smoke run's `job.log` should say `cuda True NVIDIA L4` and end with a training summary. Score the result as described in [docs/MODEL.md](../docs/MODEL.md).

## What gets created

- An S3 bucket, private and encrypted, whose objects expire after 30 days.
- An IAM role and instance profile that can only read and write that bucket.
- A security group with no inbound rules. Nobody logs in to the machine; it runs its job from user-data.
- The instance. It terminates when the job ends, and at `--max-hours` even if the job hangs.

## If something goes wrong

- **No spot capacity:** `launch` tries every zone. If none has room, add `--on-demand` (about $0.80 an hour).
- **The job fails:** `fetch` downloads `job.log`, which is uploaded every 2 minutes.
- **An instance won't stop:** `teardown` terminates every tagged instance.
- **Teardown lists leftovers:** the tagging API lags. Run it again an hour later.
- **"could not activate cost allocation tag":** an organization policy blocks this. Spend is estimated from the ledger instead.
