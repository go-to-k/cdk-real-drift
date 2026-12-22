import { App, Stack, Tags } from "aws-cdk-lib";
import { StringParameter } from "aws-cdk-lib/aws-ssm";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSsmMapTag");
const p = new StringParameter(stack, "P", { stringValue: "hello" });
Tags.of(p).add("declaredKey", "declaredVal");
app.synth();
