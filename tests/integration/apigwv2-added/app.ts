import { App, Stack } from "aws-cdk-lib";
import { CfnApi, CfnIntegration, CfnRoute } from "aws-cdk-lib/aws-apigatewayv2";

const app = new App();
const stack = new Stack(app, "CdkrdIntegApigwV2Added");

// No Stage on purpose: an AutoDeploy `$default` stage churns DeploymentId and confounds `added`.
const api = new CfnApi(stack, "Api", { name: "cdkrd-integ-v2", protocolType: "HTTP" });
const integration = new CfnIntegration(stack, "Integration", {
  apiId: api.ref,
  integrationType: "HTTP_PROXY",
  integrationUri: "https://example.com",
  integrationMethod: "GET",
  payloadFormatVersion: "1.0",
});
new CfnRoute(stack, "Route", {
  apiId: api.ref,
  routeKey: "GET /items",
  target: `integrations/${integration.ref}`,
});

app.synth();
