import { App, Stack } from "aws-cdk-lib";
import { Topic, TracingConfig } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSnsArchiveRich");

new Topic(stack, "Topic", {
  fifo: true,
  contentBasedDeduplication: true,
  messageRetentionPeriodInDays: 30,
  signatureVersion: "2",
  tracingConfig: TracingConfig.ACTIVE,
  displayName: "cdkrd sns archive rich",
});

app.synth();
