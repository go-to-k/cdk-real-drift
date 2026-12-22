import { App, CfnOutput, Stack } from "aws-cdk-lib";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkrdIntegLambdaVersionAdded");

const fn = new LambdaFunction(stack, "Fn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => {};"),
});

// The CfnOutput realizes currentVersion as a stack resource; do not remove it.
new CfnOutput(stack, "DeclaredVersionArn", { value: fn.currentVersion.functionArn });

app.synth();
