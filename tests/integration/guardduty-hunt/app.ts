// GuardDuty validates the S3 location at create, so verify.sh uploads the list files beforehand.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDetector, CfnFilter, CfnIPSet, CfnThreatIntelSet } from "aws-cdk-lib/aws-guardduty";

const bucket = process.env.GD_BUCKET;
if (!bucket) throw new Error("GD_BUCKET env is required (set by verify.sh)");

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714Gd");

const detector = new CfnDetector(stack, "HuntDetector", { enable: true });

new CfnFilter(stack, "HuntFilter", {
  detectorId: detector.ref,
  name: "cdkrd-hunt0714-filter",
  findingCriteria: {
    criterion: { severity: { Gte: 4 } },
  },
});

new CfnIPSet(stack, "HuntIpSet", {
  detectorId: detector.ref,
  name: "cdkrd-hunt0714-ipset",
  format: "TXT",
  location: `https://s3.amazonaws.com/${bucket}/iplist.txt`,
  activate: true,
});

new CfnThreatIntelSet(stack, "HuntThreatSet", {
  detectorId: detector.ref,
  name: "cdkrd-hunt0714-threatset",
  format: "TXT",
  location: `https://s3.amazonaws.com/${bucket}/threatlist.txt`,
  activate: true,
});

app.synth();
