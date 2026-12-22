import { App, Stack } from "aws-cdk-lib";
import { CfnHostedZone, CfnRecordSet } from "aws-cdk-lib/aws-route53";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRoute53Multivalue");

// example.com, .test etc. are AWS-reserved and rejected as zone names.
const zone = new CfnHostedZone(stack, "Zone", {
  name: "cdkrd-fphunt-x9z7q.com.",
});

// Values are deliberately non-alphabetical: Route53 returns them in its own order.
new CfnRecordSet(stack, "TxtRecord", {
  hostedZoneId: zone.ref,
  name: "multi.cdkrd-fphunt-x9z7q.com.",
  type: "TXT",
  ttl: "300",
  resourceRecords: ['"zeta-value"', '"alpha-value"', '"mike-value"'],
});

// IPs are deliberately non-sorted.
new CfnRecordSet(stack, "ARecord", {
  hostedZoneId: zone.ref,
  name: "a.cdkrd-fphunt-x9z7q.com.",
  type: "A",
  ttl: "300",
  resourceRecords: ["203.0.113.30", "203.0.113.10", "203.0.113.20"],
});

app.synth();
