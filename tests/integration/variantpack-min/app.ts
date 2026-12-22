import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnFileSystem } from "aws-cdk-lib/aws-efs";
import { Code, Function as LambdaFunction, Runtime, SnapStartConf } from "aws-cdk-lib/aws-lambda";
import * as path from "node:path";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714VariantPack");

new CfnFileSystem(stack, "HuntEfsProvisioned", {
  throughputMode: "provisioned",
  provisionedThroughputInMibps: 1,
});

new LambdaFunction(stack, "HuntJavaSnapStartFn", {
  runtime: Runtime.JAVA_21,
  handler: "example.Handler::handleRequest",
  code: Code.fromAsset(path.join(import.meta.dirname, "handler")),
  snapStart: SnapStartConf.ON_PUBLISHED_VERSIONS,
});
