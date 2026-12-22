// CDK UserPool defaults to RETAIN; DESTROY avoids orphaning it on teardown.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnUserPoolResourceServer, UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkrdIntegUserPoolResourceServerAdded");

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
});

new CfnUserPoolResourceServer(stack, "DeclaredRs", {
  userPoolId: pool.userPoolId,
  identifier: "https://declared.cdkrd.example",
  name: "declared",
});

app.synth();
