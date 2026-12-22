import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";

const app = new App();
const stack = new Stack(app, "CdkrdIntegKmsAliasAdded");

const key = new Key(stack, "Key", {
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: Duration.days(7),
});
key.addAlias("alias/cdkrd-integ-declared");

app.synth();
