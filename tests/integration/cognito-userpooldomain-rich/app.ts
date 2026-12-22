// The Cognito domain prefix must be globally unique, hence the distinctive value.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoUserpooldomainRich");

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
});

pool.addDomain("Domain", {
  cognitoDomain: { domainPrefix: "cdkrd-fphunt-x9z7q" },
});

app.synth();
