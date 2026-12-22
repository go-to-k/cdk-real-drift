import { App, Stack } from "aws-cdk-lib";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLambdaEnvOmit");

new Function(stack, "Fn", {
  runtime: Runtime.NODEJS_18_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ ok: true });"),
  environment: { FOO: "bar", BAZ: "qux" },
});

app.synth();
