// CDK UserPool defaults to RETAIN; DESTROY avoids orphaning it on teardown.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkrdIntegUserPoolClientAdded");

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
});

pool.addClient("DeclaredClient");

app.synth();
