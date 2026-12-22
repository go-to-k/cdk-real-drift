import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnEndpoint } from "aws-cdk-lib/aws-dms";
import { CfnQueue } from "aws-cdk-lib/aws-sqs";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegFnRevertMin");

new CfnQueue(stack, "HuntQueue", {
  visibilityTimeout: 45,
});

// Must be postgres: verify.sh sets SslMode "require", which DMS rejects for mysql without a cert.
new CfnEndpoint(stack, "HuntDmsEndpoint", {
  endpointIdentifier: "cdkrd-hunt-fn-dms-ep",
  endpointType: "source",
  engineName: "postgres",
  serverName: "hunt.invalid",
  port: 5432,
  databaseName: "huntdb",
  username: "hunter",
  password: "cdkrd-hunt-password-1",
});
