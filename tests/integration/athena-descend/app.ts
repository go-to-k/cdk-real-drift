import { App, Stack } from "aws-cdk-lib";
import { CfnWorkGroup } from "aws-cdk-lib/aws-athena";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAthenaDescend");

new CfnWorkGroup(stack, "WgDescend", {
  name: "cdkrd-integ-athena-descend",
  description: "cdkrd athena-descend fixture",
  recursiveDeleteOption: true,
  state: "ENABLED",
  // Deliberately no workGroupConfiguration, so AWS's whole default reads back.
});

app.synth();
