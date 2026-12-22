import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  CfnUserPoolGroup,
  OAuthScope,
  StringAttribute,
  UserPool,
  UserPoolClient,
} from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognito");

const pool = new UserPool(stack, "Pool", {
  selfSignUpEnabled: true,
  removalPolicy: RemovalPolicy.DESTROY,
  standardAttributes: { email: { required: true, mutable: true } },
  customAttributes: { tier: new StringAttribute({ mutable: true }) },
});

new UserPoolClient(stack, "Client", {
  userPool: pool,
  generateSecret: false,
  authFlows: { userSrp: true, userPassword: true },
  oAuth: {
    flows: { authorizationCodeGrant: true, implicitCodeGrant: true },
    scopes: [OAuthScope.OPENID, OAuthScope.EMAIL, OAuthScope.PROFILE],
    callbackUrls: ["https://a.example/cb", "https://b.example/cb"],
  },
});

new CfnUserPoolGroup(stack, "Group", {
  userPoolId: pool.userPoolId,
  groupName: "cdkrd-integ-group",
  description: "cdk-real-drift integ group",
});

app.synth();
