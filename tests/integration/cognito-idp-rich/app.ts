import { App, Stack } from "aws-cdk-lib";
import { CfnUserPool, CfnUserPoolIdentityProvider } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoIdpRich");

const pool = new CfnUserPool(stack, "Pool", {
  userPoolName: "cdkrd-idp-pool",
});

new CfnUserPoolIdentityProvider(stack, "Idp", {
  userPoolId: pool.ref,
  providerName: "Google",
  providerType: "Google",
  providerDetails: {
    client_id: "dummy-client-id.apps.googleusercontent.com",
    client_secret: "dummy-client-secret",
    authorize_scopes: "openid email profile",
  },
  attributeMapping: {
    email: "email",
    username: "sub",
  },
});

app.synth();
