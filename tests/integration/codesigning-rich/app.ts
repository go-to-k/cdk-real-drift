import { App, Stack } from "aws-cdk-lib";
import { CfnSigningProfile } from "aws-cdk-lib/aws-signer";
import { CfnCodeSigningConfig } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCodeSigningRich");

const profile = new CfnSigningProfile(stack, "Profile", {
  platformId: "AWSLambda-SHA384-ECDSA",
});

new CfnCodeSigningConfig(stack, "Csc", {
  description: "cdkrd code signing probe",
  allowedPublishers: {
    signingProfileVersionArns: [profile.attrProfileVersionArn],
  },
  // CodeSigningPolicies omitted on purpose so AWS fills the "Warn" default.
});

app.synth();
