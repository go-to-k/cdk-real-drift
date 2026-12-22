import { App, CfnCondition, CfnParameter, Fn, Stack } from "aws-cdk-lib";
import { CfnTopic } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCfnConditions");

const isProd = new CfnParameter(stack, "IsProd", {
  type: "String",
  allowedValues: ["true", "false"],
  default: "false",
});
const prodCond = new CfnCondition(stack, "ProdCond", {
  expression: Fn.conditionEquals(isProd.valueAsString, "true"),
});
const devCond = new CfnCondition(stack, "DevCond", {
  expression: Fn.conditionEquals(isProd.valueAsString, "false"),
});

const prodOnly = new CfnTopic(stack, "ProdOnlyTopic", {
  displayName: "prod-only",
});
prodOnly.cfnOptions.condition = prodCond;

const devOnly = new CfnTopic(stack, "DevOnlyTopic", {
  displayName: "dev-only",
});
devOnly.cfnOptions.condition = devCond;

new CfnTopic(stack, "AlwaysTopic", {
  displayName: Fn.conditionIf(prodCond.logicalId, "prod-name", "dev-name").toString(),
});

app.synth();
