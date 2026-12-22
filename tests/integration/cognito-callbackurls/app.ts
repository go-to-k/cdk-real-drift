import { App, Stack } from "aws-cdk-lib";
import { CfnUserPool, CfnUserPoolClient } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoCallbackUrls");

const pool = new CfnUserPool(stack, "Pool", {
  userPoolName: "cdkrd-fp-callbackurls",
});

// URL order is deliberately non-canonical (reorder probe).
new CfnUserPoolClient(stack, "Client", {
  userPoolId: pool.ref,
  clientName: "cdkrd-fp-callbackurls-client",
  allowedOAuthFlowsUserPoolClient: true,
  allowedOAuthFlows: ["code", "implicit"],
  allowedOAuthScopes: ["openid", "email", "profile"],
  supportedIdentityProviders: ["COGNITO"],
  callbackUrLs: [
    "https://zeta.example.com/callback",
    "https://alpha.example.com/callback",
    "https://mike.example.com/callback",
  ],
  logoutUrLs: [
    "https://zeta.example.com/logout",
    "https://alpha.example.com/logout",
    "https://mike.example.com/logout",
  ],
});

app.synth();
