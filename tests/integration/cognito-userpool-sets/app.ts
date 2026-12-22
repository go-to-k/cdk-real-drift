import { App, Stack } from "aws-cdk-lib";
import { CfnUserPool, CfnUserPoolResourceServer } from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoUserPoolSets");

const pool = new CfnUserPool(stack, "Pool", {
  userPoolName: "cdkrd-userpool-sets",
  // Scrambled (non-alphabetical) on purpose (reorder probe).
  aliasAttributes: ["preferred_username", "phone_number", "email"],
  adminCreateUserConfig: { allowAdminCreateUserOnly: true },
});

new CfnUserPoolResourceServer(stack, "ResourceServer", {
  userPoolId: pool.ref,
  identifier: "cdkrd-api",
  name: "cdkrd-resource-server",
  // Scrambled (non-alphabetical) by ScopeName on purpose (reorder probe).
  scopes: [
    { scopeName: "zeta.write", scopeDescription: "zeta scope" },
    { scopeName: "alpha.read", scopeDescription: "alpha scope" },
    { scopeName: "mike.admin", scopeDescription: "mike scope" },
  ],
});

app.synth();
