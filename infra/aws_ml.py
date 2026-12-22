"""Run the GPU training jobs on AWS with tagged, tracked, self-terminating resources.

Every resource carries the tag Project=weightconvert-ml and is recorded in
infra/ledger.json, which is committed so the clean-up is auditable. Nothing here
creates access keys or other long-lived credentials: the instance gets a role,
and the role only reaches this project's bucket.

  python infra/aws_ml.py setup                      # bucket, role, security group, cost tag
  python infra/aws_ml.py launch --job train/jobs/enc32.sh [--max-hours 3] [--type g6.xlarge] [--on-demand]
  python infra/aws_ml.py status                     # instances, spend estimate, finished runs
  python infra/aws_ml.py fetch --run <run-id>       # results -> train/runs/<run-id>/
  python infra/aws_ml.py teardown                   # delete everything in the ledger, then verify

Needs boto3 and credentials in the environment. Region defaults to us-east-1.
"""
import argparse
import datetime as dt
import io
import json
import os
import secrets
import sys
import tarfile
import time
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parent.parent
LEDGER = ROOT / "infra" / "ledger.json"
REGION = os.environ.get("WC_AWS_REGION", "us-east-1")
TAG = {"Key": "Project", "Value": "weightconvert-ml"}
NAME = "weightconvert-ml"
BUDGET_USD = 50.0
# Files the instance needs. Everything else stays local.
SHIP = ["train", "data/nl/train-synth.jsonl", "data/nl/calib-synth.jsonl", "data/nl/test-synth.jsonl",
        "data/ingredients.json", "data/units.json", "data/aliases.json"]
AMI_PARAM = "/aws/service/deeplearning/ami/x86_64/base-oss-nvidia-driver-gpu-ubuntu-22.04/latest/ami-id"
ON_DEMAND_USD = {"g6.xlarge": 0.8048, "g6.2xlarge": 0.9776, "g6.4xlarge": 1.3232}


def now():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def c(service):
    return boto3.client(service, region_name=REGION)


def load_ledger():
    if LEDGER.exists():
        return json.loads(LEDGER.read_text())
    return {"project": TAG["Value"], "region": REGION, "budget_usd": BUDGET_USD, "resources": {}, "runs": [], "events": []}


def bucket_of(led):
    """The project bucket. Older ledgers have the account ID redacted from its name
    ("<account>"); then find the bucket by its name pattern and Project tag."""
    name = led["resources"].get("bucket")
    if not name or "<account>" not in name:
        return name
    prefix, suffix = name.split("<account>")
    s3 = c("s3")
    for b in s3.list_buckets()["Buckets"]:
        if b["Name"].startswith(prefix) and b["Name"].endswith(suffix):
            try:
                tags = s3.get_bucket_tagging(Bucket=b["Name"])["TagSet"]
            except ClientError:
                continue
            if TAG in tags:
                return b["Name"]
    sys.exit(f"bucket {name} not found")


def save_ledger(led):
    LEDGER.write_text(json.dumps(led, indent=2) + "\n")


def event(led, what, **kw):
    led["events"].append({"at": now(), "what": what, **kw})
    save_ledger(led)
    print(what, json.dumps(kw) if kw else "")


# ---------------------------------------------------------------- setup

def setup(args):
    led = load_ledger()
    r = led["resources"]
    c("sts").get_caller_identity()  # fail early on bad credentials; the account ID is not recorded

    if "bucket" not in r:
        bucket = f"{NAME}-{secrets.token_hex(6)}"  # no account ID: the ledger is committed to a public repo
        s3 = c("s3")
        kw = {} if REGION == "us-east-1" else {"CreateBucketConfiguration": {"LocationConstraint": REGION}}
        s3.create_bucket(Bucket=bucket, **kw)
        r["bucket"] = bucket
        event(led, "created bucket", bucket=bucket)
        s3.put_public_access_block(Bucket=bucket, PublicAccessBlockConfiguration={
            "BlockPublicAcls": True, "IgnorePublicAcls": True, "BlockPublicPolicy": True, "RestrictPublicBuckets": True})
        s3.put_bucket_encryption(Bucket=bucket, ServerSideEncryptionConfiguration={
            "Rules": [{"ApplyServerSideEncryptionByDefault": {"SSEAlgorithm": "AES256"}}]})
        s3.put_bucket_tagging(Bucket=bucket, Tagging={"TagSet": [TAG]})
        s3.put_bucket_lifecycle_configuration(Bucket=bucket, LifecycleConfiguration={"Rules": [
            {"ID": "expire", "Status": "Enabled", "Filter": {"Prefix": ""}, "Expiration": {"Days": 30}}]})

    iam = c("iam")
    role = f"{NAME}-instance"
    if "role" not in r:
        trust = {"Version": "2012-10-17", "Statement": [
            {"Effect": "Allow", "Principal": {"Service": "ec2.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
        iam.create_role(RoleName=role, AssumeRolePolicyDocument=json.dumps(trust), Tags=[TAG],
                        Description="weightconvert-ml training instance; reads/writes only its bucket",
                        MaxSessionDuration=3600)
        r["role"] = role
        event(led, "created role", role=role)
    policy = {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["s3:GetObject", "s3:PutObject"], "Resource": f"arn:aws:s3:::{bucket_of(led)}/*"},
        {"Effect": "Allow", "Action": ["s3:ListBucket"], "Resource": f"arn:aws:s3:::{bucket_of(led)}"}]}
    iam.put_role_policy(RoleName=role, PolicyName="bucket-only", PolicyDocument=json.dumps(policy))
    if "instance_profile" not in r:
        iam.create_instance_profile(InstanceProfileName=role, Tags=[TAG])
        iam.add_role_to_instance_profile(InstanceProfileName=role, RoleName=role)
        r["instance_profile"] = role
        event(led, "created instance profile", name=role)
        time.sleep(10)  # IAM is eventually consistent

    ec2 = c("ec2")
    if "security_group" not in r:
        vpc = ec2.describe_vpcs(Filters=[{"Name": "isDefault", "Values": ["true"]}])["Vpcs"][0]["VpcId"]
        sg = ec2.create_security_group(GroupName=f"{NAME}-{secrets.token_hex(2)}", VpcId=vpc,
                                       Description="weightconvert-ml: no inbound access",
                                       TagSpecifications=[{"ResourceType": "security-group", "Tags": [TAG]}])["GroupId"]
        r["security_group"] = sg
        r["vpc"] = vpc
        event(led, "created security group (no inbound rules)", group=sg)

    try:  # lets Cost Explorer and Budgets filter on the tag; takes up to 24h to show data
        c("ce").update_cost_allocation_tags_status(CostAllocationTagsStatus=[{"TagKey": "Project", "Status": "Active"}])
        event(led, "activated cost allocation tag Project")
    except Exception as e:  # not fatal: the ledger estimate still tracks spend
        event(led, "could not activate cost allocation tag", error=str(e))
    save_ledger(led)


# ---------------------------------------------------------------- launch

def user_data(bucket, run_id, job, max_hours):
    return f"""#!/bin/bash
# Self-terminating training job for weightconvert-ml run {run_id}.
set -uo pipefail
shutdown -h +{int(max_hours * 60)}   # hard stop even if the job hangs
exec > /var/log/wc-job.log 2>&1
cd /opt && mkdir -p wc && cd wc
aws s3 cp s3://{bucket}/runs/{run_id}/code.tgz . && tar xzf code.tgz
nvidia-smi
python3 -m venv /opt/venv || (apt-get update -q && apt-get install -y -q python3-venv && python3 -m venv /opt/venv)
. /opt/venv/bin/activate
pip install -q --upgrade pip && pip install -q -r train/requirements.txt
export HF_HUB_DISABLE_TELEMETRY=1 RUN_ID={run_id}
( while sleep 120; do aws s3 cp /var/log/wc-job.log s3://{bucket}/runs/{run_id}/job.log --only-show-errors; done ) &
bash {job}
echo "exit=$?" > train/runs/EXIT
aws s3 cp /var/log/wc-job.log s3://{bucket}/runs/{run_id}/job.log --only-show-errors
aws s3 sync train/runs s3://{bucket}/runs/{run_id}/out --only-show-errors
shutdown -h now
"""


def ship_tarball():
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for p in SHIP:
            tar.add(ROOT / p, arcname=p, filter=lambda t: None if "/runs" in t.name or "__pycache__" in t.name else t)
    return buf.getvalue()


def launch(args):
    led = load_ledger()
    r = led["resources"]
    if "bucket" not in r:
        sys.exit("run setup first")
    if args.type not in ON_DEMAND_USD:
        sys.exit(f"unknown instance type {args.type}: add its on-demand price to ON_DEMAND_USD first")
    refresh_runs(led)
    committed = worst_case_spend(led)
    if committed + args.max_hours * ON_DEMAND_USD[args.type] > BUDGET_USD:
        sys.exit(f"refusing: worst-case spend {committed:.2f} (open runs charged to their max hours) "
                 f"+ this run's worst case would pass ${BUDGET_USD}")

    run_id = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%d-%H%M%S")
    c("s3").put_object(Bucket=bucket_of(led), Key=f"runs/{run_id}/code.tgz", Body=ship_tarball())
    ami = c("ssm").get_parameter(Name=AMI_PARAM)["Parameter"]["Value"]
    ec2 = c("ec2")
    subnet = ec2.describe_subnets(Filters=[{"Name": "vpc-id", "Values": [r["vpc"]]},
                                           {"Name": "default-for-az", "Values": ["true"]}])["Subnets"]
    tags = [TAG, {"Key": "Name", "Value": f"{NAME}-{run_id}"}, {"Key": "Run", "Value": run_id}]
    base = dict(ImageId=ami, InstanceType=args.type, MinCount=1, MaxCount=1,
                IamInstanceProfile={"Name": r["instance_profile"]},
                UserData=user_data(bucket_of(led), run_id, args.job, args.max_hours),
                InstanceInitiatedShutdownBehavior="terminate",
                MetadataOptions={"HttpTokens": "required", "HttpEndpoint": "enabled"},
                BlockDeviceMappings=[{"DeviceName": "/dev/sda1", "Ebs": {
                    "VolumeSize": 120, "VolumeType": "gp3", "DeleteOnTermination": True, "Encrypted": True}}],
                TagSpecifications=[{"ResourceType": t, "Tags": tags} for t in ("instance", "volume", "network-interface")])
    if not args.on_demand:
        base["InstanceMarketOptions"] = {"MarketType": "spot", "SpotOptions": {
            "SpotInstanceType": "one-time", "InstanceInterruptionBehavior": "terminate"}}
        base["TagSpecifications"].append({"ResourceType": "spot-instances-request", "Tags": tags})
    inst, last = None, None
    for sn in sorted(subnet, key=lambda s: s["AvailabilityZone"]):
        try:
            inst = ec2.run_instances(**base, NetworkInterfaces=[{
                "DeviceIndex": 0, "SubnetId": sn["SubnetId"], "Groups": [r["security_group"]],
                "AssociatePublicIpAddress": True}])["Instances"][0]
            break
        except ClientError as e:  # no capacity in this zone: try the next one
            last = e
            if e.response["Error"]["Code"] not in ("InsufficientInstanceCapacity", "Unsupported",
                                                    "SpotMaxPriceTooLow", "InvalidParameterValue"):
                raise
    if inst is None:
        sys.exit(f"no capacity in any zone: {last}")
    price = ON_DEMAND_USD.get(args.type, 1.5)
    if not args.on_demand:
        hist = ec2.describe_spot_price_history(InstanceTypes=[args.type], ProductDescriptions=["Linux/UNIX"],
                                               AvailabilityZone=inst["Placement"]["AvailabilityZone"], MaxResults=1)
        if hist["SpotPriceHistory"]:
            price = float(hist["SpotPriceHistory"][0]["SpotPrice"])
    led["runs"].append({"run": run_id, "instance": inst["InstanceId"], "type": args.type, "job": args.job,
                        "market": "on-demand" if args.on_demand else "spot", "usd_per_hour": price,
                        "az": inst["Placement"]["AvailabilityZone"], "launched": now(), "max_hours": args.max_hours,
                        "ended": None})
    event(led, "launched instance", run=run_id, instance=inst["InstanceId"], usd_per_hour=price)


# ---------------------------------------------------------------- status / spend

def refresh_runs(led):
    ec2 = c("ec2")
    open_runs = [x for x in led["runs"] if not x["ended"]]
    if not open_runs:
        return
    res = ec2.describe_instances(InstanceIds=[x["instance"] for x in open_runs])
    by_id = {i["InstanceId"]: i for rv in res["Reservations"] for i in rv["Instances"]}
    for x in open_runs:
        i = by_id.get(x["instance"])
        x["state"] = i["State"]["Name"] if i else "gone"
        if x["state"] in ("terminated", "gone"):
            reason = (i or {}).get("StateTransitionReason", "")
            x["ended"] = now()
            x["end_reason"] = reason
    save_ledger(led)


def hours(x):
    start = dt.datetime.fromisoformat(x["launched"])
    end = dt.datetime.fromisoformat(x["ended"]) if x["ended"] else dt.datetime.now(dt.timezone.utc)
    return max((end - start).total_seconds(), 60) / 3600


def estimate_spend(led):
    """Upper-bound estimate: instance hours x price, + EBS and S3 (small)."""
    ec2 = sum(hours(x) * x["usd_per_hour"] for x in led["runs"])
    ebs = sum(hours(x) * 120 * 0.08 / 730 for x in led["runs"])
    return round(ec2 + ebs + 0.05, 2)


def worst_case_spend(led):
    """Like estimate_spend, but runs still open are charged for their full max_hours
    at the on-demand price, so several launches can't add up past the budget."""
    total = 0.05
    for x in led["runs"]:
        h = hours(x) if x["ended"] else max(hours(x), x["max_hours"])
        price = x["usd_per_hour"] if x["ended"] else max(x["usd_per_hour"], ON_DEMAND_USD.get(x["type"], 0))
        total += h * price + h * 120 * 0.08 / 730
    return round(total, 2)


def status(args):
    led = load_ledger()
    refresh_runs(led)
    for x in led["runs"]:
        print(f"{x['run']}  {x['instance']}  {x['type']} {x['market']}  ${x['usd_per_hour']}/h  "
              f"{x.get('state', '?')}  {hours(x):.2f}h  {x.get('end_reason', '')}")
    if led["resources"].get("bucket"):
        s3 = c("s3")
        for x in led["runs"]:
            keys = s3.list_objects_v2(Bucket=bucket_of(led), Prefix=f"runs/{x['run']}/out/").get("KeyCount", 0)
            print(f"  {x['run']}: {keys} result files uploaded")
    led["spend_estimate_usd"] = estimate_spend(led)
    save_ledger(led)
    print(f"estimated spend so far: ${led['spend_estimate_usd']} of ${BUDGET_USD}")
    try:
        end = dt.date.today() + dt.timedelta(days=1)
        ce = c("ce").get_cost_and_usage(
            TimePeriod={"Start": led["events"][0]["at"][:10], "End": end.isoformat()}, Granularity="MONTHLY",
            Metrics=["UnblendedCost"], Filter={"Tags": {"Key": "Project", "Values": [TAG["Value"]]}})
        billed = sum(float(t["Total"]["UnblendedCost"]["Amount"]) for t in ce["ResultsByTime"])
        print(f"billed so far by Cost Explorer for the tag (lags up to a day): ${billed:.2f}")
    except Exception as e:
        print(f"Cost Explorer unavailable: {e}")


def fetch(args):
    led = load_ledger()
    s3 = c("s3")
    bucket = bucket_of(led)
    dest = ROOT / "train" / "runs" / args.run
    paginator = s3.get_paginator("list_objects_v2")
    n = 0
    for page in paginator.paginate(Bucket=bucket, Prefix=f"runs/{args.run}/"):
        for o in page.get("Contents", []):
            key = o["Key"]
            rel = key[len(f"runs/{args.run}/"):]
            if rel == "code.tgz" or (not args.weights and "/model/" in rel):
                continue
            out = dest / rel
            out.parent.mkdir(parents=True, exist_ok=True)
            s3.download_file(bucket, key, str(out))
            n += 1
    print(f"fetched {n} files to {dest}")


# ---------------------------------------------------------------- teardown

def teardown(args):
    led = load_ledger()
    r = led["resources"]
    ec2, iam, s3 = c("ec2"), c("iam"), c("s3")

    tagged = ec2.describe_instances(Filters=[{"Name": "tag:Project", "Values": [TAG["Value"]]},
                                             {"Name": "instance-state-name",
                                              "Values": ["pending", "running", "stopping", "stopped"]}])
    ids = [i["InstanceId"] for rv in tagged["Reservations"] for i in rv["Instances"]]
    if ids:
        ec2.terminate_instances(InstanceIds=ids)
        ec2.get_waiter("instance_terminated").wait(InstanceIds=ids)
        event(led, "terminated instances", ids=ids)
    refresh_runs(led)

    reqs = ec2.describe_spot_instance_requests(Filters=[{"Name": "tag:Project", "Values": [TAG["Value"]]},
                                                         {"Name": "state", "Values": ["open", "active"]}])
    rids = [q["SpotInstanceRequestId"] for q in reqs["SpotInstanceRequests"]]
    if rids:
        ec2.cancel_spot_instance_requests(SpotInstanceRequestIds=rids)
        event(led, "cancelled spot requests", ids=rids)

    if r.get("security_group"):
        for attempt in range(12):  # network interfaces can take a minute to release
            try:
                ec2.delete_security_group(GroupId=r["security_group"])
                event(led, "deleted security group", group=r.pop("security_group"))
                break
            except ClientError as e:
                if "DependencyViolation" not in str(e) or attempt == 11:
                    event(led, "could not delete security group; re-run teardown", error=str(e))
                    raise
                time.sleep(10)

    if r.get("instance_profile"):
        try:
            iam.remove_role_from_instance_profile(InstanceProfileName=r["instance_profile"], RoleName=r["role"])
        except ClientError:
            pass
        iam.delete_instance_profile(InstanceProfileName=r["instance_profile"])
        event(led, "deleted instance profile", name=r.pop("instance_profile"))
    if r.get("role"):
        for p in iam.list_role_policies(RoleName=r["role"])["PolicyNames"]:
            iam.delete_role_policy(RoleName=r["role"], PolicyName=p)
        iam.delete_role(RoleName=r["role"])
        event(led, "deleted role", role=r.pop("role"))

    if r.get("bucket"):
        b = bucket_of(led)
        paginator = s3.get_paginator("list_object_versions")
        for page in paginator.paginate(Bucket=b):
            objs = [{"Key": o["Key"], "VersionId": o["VersionId"]}
                    for o in page.get("Versions", []) + page.get("DeleteMarkers", [])]
            if objs:
                s3.delete_objects(Bucket=b, Delete={"Objects": objs})
        s3.delete_bucket(Bucket=b)
        event(led, "deleted bucket", bucket=r.pop("bucket"))
    r.pop("vpc", None)

    # verify: nothing with the tag is left
    left = c("resourcegroupstaggingapi").get_resources(TagFilters=[{"Key": "Project", "Values": [TAG["Value"]]}])
    live = [x["ResourceARN"] for x in left["ResourceTagMappingList"]]
    inst = [a.rsplit("/", 1)[1] for a in live if ":instance/" in a]
    if inst:  # terminated instances stay listed for a while; they cost nothing
        st = ec2.describe_instances(InstanceIds=inst)
        gone = {i["InstanceId"] for rv in st["Reservations"] for i in rv["Instances"]
                if i["State"]["Name"] == "terminated"}
        live = [a for a in live if a.rsplit("/", 1)[-1] not in gone]
    led["spend_estimate_usd"] = estimate_spend(led)
    event(led, "teardown complete", remaining_tagged=live, spend_estimate_usd=led["spend_estimate_usd"])
    if live:
        print("NOTE: the tagging API can list terminated instances and deleted volumes for up to an hour;"
              " re-run teardown later to confirm.")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("setup")
    lp = sub.add_parser("launch")
    lp.add_argument("--job", default="train/jobs/enc32.sh")
    lp.add_argument("--type", default="g6.xlarge")
    lp.add_argument("--max-hours", type=float, default=3)
    lp.add_argument("--on-demand", action="store_true")
    sub.add_parser("status")
    fp = sub.add_parser("fetch")
    fp.add_argument("--run", required=True)
    fp.add_argument("--weights", action="store_true", help="also download LM weights")
    sub.add_parser("teardown")
    a = ap.parse_args()
    {"setup": setup, "launch": launch, "status": status, "fetch": fetch, "teardown": teardown}[a.cmd](a)


if __name__ == "__main__":
    main()
