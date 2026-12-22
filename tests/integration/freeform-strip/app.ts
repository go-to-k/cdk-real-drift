import { App, Stack } from "aws-cdk-lib";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegFreeform");
new Function(stack, "TestFn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ statusCode: 200 });"),
  environment: {
    APP_VERSION: "x",
    CONFIG: JSON.stringify({ region: "us-east-1", mode: "a" }),
  },
});
app.synth();
