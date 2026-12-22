import { App, Stack } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegKmsRotationRevert");

new Key(stack, "Key", {
  description: "cdkrd kms rotation revert probe",
  enableKeyRotation: true,
});

app.synth();
