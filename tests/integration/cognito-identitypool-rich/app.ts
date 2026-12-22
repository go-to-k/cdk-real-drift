import { App, Stack } from "aws-cdk-lib";
import { CfnIdentityPool, CfnIdentityPoolRoleAttachment } from "aws-cdk-lib/aws-cognito";
import { FederatedPrincipal, PolicyStatement, Role } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoIdPoolRich");

const pool = new CfnIdentityPool(stack, "IdPool", {
  allowUnauthenticatedIdentities: true,
});

const unauthRole = new Role(stack, "UnauthRole", {
  assumedBy: new FederatedPrincipal(
    "cognito-identity.amazonaws.com",
    {
      StringEquals: { "cognito-identity.amazonaws.com:aud": pool.ref },
      "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": "unauthenticated" },
    },
    "sts:AssumeRoleWithWebIdentity",
  ),
});
unauthRole.addToPolicy(
  new PolicyStatement({
    actions: ["mobileanalytics:PutEvents", "cognito-sync:*"],
    resources: ["*"],
  }),
);

new CfnIdentityPoolRoleAttachment(stack, "RoleAttachment", {
  identityPoolId: pool.ref,
  roles: { unauthenticated: unauthRole.roleArn },
});

app.synth();
