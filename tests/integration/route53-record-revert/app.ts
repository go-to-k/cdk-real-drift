// Use a non-reserved placeholder domain: example.* is AWS-reserved and rejected.
import { App, Duration, Stack } from "aws-cdk-lib";
import { ARecord, PublicHostedZone, RecordTarget } from "aws-cdk-lib/aws-route53";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRoute53RecordRevert");

const zone = new PublicHostedZone(stack, "Zone", {
  zoneName: "cdkrd-revert-x9z7q.com",
});

new ARecord(stack, "Rec", {
  zone,
  recordName: "www",
  target: RecordTarget.fromIpAddresses("203.0.113.10"),
  ttl: Duration.minutes(5),
});

app.synth();
