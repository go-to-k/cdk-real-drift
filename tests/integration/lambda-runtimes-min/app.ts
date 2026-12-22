// The asset is a dummy zip: Lambda does not validate the handler at create time, and it is never
// invoked.
import { App, Stack, Tags } from "aws-cdk-lib";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0713LambdaRuntimes");

new LambdaFunction(stack, "HuntDotnet", {
  runtime: Runtime.DOTNET_8,
  handler: "App::App.Function::Handler",
  code: Code.fromAsset("./handler"),
});

new LambdaFunction(stack, "HuntRuby", {
  runtime: Runtime.RUBY_3_3,
  handler: "handler.handler",
  code: Code.fromAsset("./handler"),
});

new LambdaFunction(stack, "HuntProvided", {
  runtime: Runtime.PROVIDED_AL2023,
  handler: "bootstrap",
  code: Code.fromAsset("./handler"),
});
