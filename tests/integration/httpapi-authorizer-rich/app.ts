import { App, Stack } from "aws-cdk-lib";
import { CfnAuthorizer, HttpApi } from "aws-cdk-lib/aws-apigatewayv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegHttpApiAuthorizerRich");

const api = new HttpApi(stack, "Api");

new CfnAuthorizer(stack, "Authorizer", {
  apiId: api.apiId,
  authorizerType: "JWT",
  name: "cdkrd-jwt-auth",
  identitySource: ["$request.header.Authorization"],
  jwtConfiguration: {
    // Must be a real OIDC issuer: API Gateway checks its discovery endpoint at create time.
    issuer: "https://accounts.google.com",
    audience: ["cdkrd-audience"],
  },
});

app.synth();
