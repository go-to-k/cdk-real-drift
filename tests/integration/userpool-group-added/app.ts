// CDK UserPool defaults to RETAIN; DESTROY avoids orphaning it on teardown.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnUserPoolGroup, UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkrdIntegUserPoolGroupAdded");

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
});

new CfnUserPoolGroup(stack, "DeclaredGroup", {
  userPoolId: pool.userPoolId,
  groupName: "declared-group",
});

app.synth();
