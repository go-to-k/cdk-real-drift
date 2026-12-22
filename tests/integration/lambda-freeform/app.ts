import { App, Stack } from "aws-cdk-lib";
import { Alias, Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLambdaFreeform");
const fn = new Function(stack, "Fn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ statusCode: 200 });"),
  environment: { USER_POOL_ID_PARAMETER_STORE_NAME: "/auth/goto/user-pool-id" },
});
new Alias(stack, "Alias", { aliasName: "live", version: fn.currentVersion });
app.synth();
