import { App, CfnResource, Stack } from "aws-cdk-lib";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAtDefault");

new Function(stack, "DefaultFn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ statusCode: 200 });"),
  description: "cdk-real-drift atDefault integration test function",
});

// No Properties on purpose: AWS's default security settings must read back as undeclared.
new CfnResource(stack, "BareBucket", { type: "AWS::S3::Bucket" });

app.synth();
