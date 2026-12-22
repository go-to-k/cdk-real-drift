import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnUserPoolUser, UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoUserPoolUserRich");

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
  selfSignUpEnabled: false,
});

new CfnUserPoolUser(stack, "User", {
  userPoolId: pool.userPoolId,
  username: "cdkrd-readgap-user",
  messageAction: "SUPPRESS",
  userAttributes: [{ name: "email", value: "cdkrd@example.com" }],
});

app.synth();
