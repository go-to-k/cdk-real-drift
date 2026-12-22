import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnRule } from "aws-cdk-lib/aws-events";
import { CfnStream } from "aws-cdk-lib/aws-kinesis";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntRevertToggle0713");

// No State on purpose: the undeclared default is under test.
new CfnRule(stack, "Rule", {
  scheduleExpression: "rate(1 day)",
});

// No RetentionPeriodHours on purpose: the undeclared default is under test.
new CfnStream(stack, "Stream", {
  shardCount: 1,
});

app.synth();
