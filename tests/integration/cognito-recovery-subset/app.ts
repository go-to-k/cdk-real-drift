import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { AccountRecovery, UserPool } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoRecoverySubset");

new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
  selfSignUpEnabled: false,
  // Keep two recovery mechanisms so a reorder or an injected default can show.
  accountRecovery: AccountRecovery.EMAIL_AND_PHONE_WITHOUT_MFA,
});

app.synth();
