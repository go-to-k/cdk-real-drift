// The handler asset is a placeholder, never invoked; create only needs the zip to exist.
import { App, Stack, Tags } from "aws-cdk-lib";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import * as path from "node:path";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegLambdaJavaMin");

new LambdaFunction(stack, "HuntJavaFn", {
  runtime: Runtime.JAVA_21,
  handler: "example.Handler::handleRequest",
  code: Code.fromAsset(path.join(import.meta.dirname, "handler")),
});
