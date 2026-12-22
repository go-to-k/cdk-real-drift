// The JWT issuer must be a real OIDC provider: create validates its discovery endpoint.
import { App, Stack } from "aws-cdk-lib";
import { CfnApi, CfnAuthorizer } from "aws-cdk-lib/aws-apigatewayv2";

const app = new App();
const stack = new Stack(app, "CdkrdIntegApiGwV2AuthorizerAdded");

// No Stage on purpose: an AutoDeploy `$default` stage churns DeploymentId and confounds `added`.
const api = new CfnApi(stack, "Api", { name: "cdkrd-integ-v2-auth", protocolType: "HTTP" });
new CfnAuthorizer(stack, "DeclaredAuth", {
  apiId: api.ref,
  authorizerType: "JWT",
  name: "declared",
  identitySource: ["$request.header.Authorization"],
  jwtConfiguration: { issuer: "https://accounts.google.com", audience: ["cdkrd"] },
});

app.synth();
