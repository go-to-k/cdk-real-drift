// Declare only AWSRegion, no Bias: the test expects AWS's Bias=0 first, then adds a Bias out of
// band.
import { App, Stack } from "aws-cdk-lib";
import { CfnHostedZone, CfnRecordSet } from "aws-cdk-lib/aws-route53";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRoute53Geo");
const zone = new CfnHostedZone(stack, "Zone", {
  name: "geoproximity.cdkrd-integ-test.com",
});
new CfnRecordSet(stack, "GeoRec", {
  hostedZoneId: zone.attrId,
  name: "geo.geoproximity.cdkrd-integ-test.com.",
  type: "A",
  setIdentifier: "g1",
  ttl: "60",
  resourceRecords: ["1.2.3.4"],
  geoProximityLocation: { awsRegion: "us-east-1" },
});
app.synth();
