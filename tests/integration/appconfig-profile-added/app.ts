// Delete out-of-band profiles before delstack: AppConfig won't delete an app that has any.
import { App, Stack } from "aws-cdk-lib";
import { CfnApplication, CfnConfigurationProfile } from "aws-cdk-lib/aws-appconfig";

const app = new App();
const stack = new Stack(app, "CdkrdIntegAppConfigProfileAdded");

const appc = new CfnApplication(stack, "App", { name: "cdkrd-integ-appconfig-prof" });

new CfnConfigurationProfile(stack, "DeclaredProfile", {
  applicationId: appc.ref,
  name: "declared",
  locationUri: "hosted",
});

app.synth();
