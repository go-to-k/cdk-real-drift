// Delete out-of-band environments before delstack: AppConfig won't delete an app that has any.
import { App, Stack } from "aws-cdk-lib";
import { CfnApplication, CfnEnvironment } from "aws-cdk-lib/aws-appconfig";

const app = new App();
const stack = new Stack(app, "CdkrdIntegAppConfigEnvAdded");

const appc = new CfnApplication(stack, "App", { name: "cdkrd-integ-appconfig" });

new CfnEnvironment(stack, "DeclaredEnv", {
  applicationId: appc.ref,
  name: "declared",
});

app.synth();
