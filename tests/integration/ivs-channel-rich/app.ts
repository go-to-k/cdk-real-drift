import { App, Stack } from "aws-cdk-lib";
import { CfnChannel } from "aws-cdk-lib/aws-ivs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIvsChannelRich");

new CfnChannel(stack, "Channel", {
  name: "cdkrd-ivs-channel-rich",
});

app.synth();
