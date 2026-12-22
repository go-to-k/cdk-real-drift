import { App, Stack } from "aws-cdk-lib";
import { CfnApiDestination, CfnConnection } from "aws-cdk-lib/aws-events";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEventsApiDestRich");

const connection = new CfnConnection(stack, "Connection", {
  name: "cdkrd-apidest-connection",
  description: "cdkrd api destination connection",
  authorizationType: "API_KEY",
  authParameters: {
    apiKeyAuthParameters: {
      apiKeyName: "x-api-key",
      apiKeyValue: "cdkrd-placeholder-key",
    },
    invocationHttpParameters: {
      headerParameters: [
        { key: "x-custom-header", value: "cdkrd", isValueSecret: false },
      ],
    },
  },
});

new CfnApiDestination(stack, "ApiDestination", {
  name: "cdkrd-apidest-rich",
  description: "cdkrd api destination",
  connectionArn: connection.attrArn,
  invocationEndpoint: "https://example.com/webhook",
  httpMethod: "POST",
  // Leave InvocationRateLimitPerSecond undeclared: the AWS default (300) is under test.
});

app.synth();
