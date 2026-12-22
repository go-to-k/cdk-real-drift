import { App, Stack } from "aws-cdk-lib";
import { CfnHostedZone, CfnRecordSet } from "aws-cdk-lib/aws-route53";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegR53");

const zoneName = "cdkrd-r53-integ.internal.";
const zone = new CfnHostedZone(stack, "Zone", { name: zoneName });

const common = {
  hostedZoneId: zone.ref,
  name: `app.${zoneName}`,
  type: "A",
  ttl: "60",
};
new CfnRecordSet(stack, "Blue", {
  ...common,
  setIdentifier: "blue",
  weight: 10,
  resourceRecords: ["1.1.1.1"],
});
new CfnRecordSet(stack, "Green", {
  ...common,
  setIdentifier: "green",
  weight: 90,
  resourceRecords: ["2.2.2.2"],
});

app.synth();
