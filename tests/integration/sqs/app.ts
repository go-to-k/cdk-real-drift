import { App, Duration, Stack, Tags } from "aws-cdk-lib";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSqs");

const dlq = new Queue(stack, "Dlq", { retentionPeriod: Duration.days(14) });
const queue = new Queue(stack, "Main", {
  visibilityTimeout: Duration.seconds(45),
  retentionPeriod: Duration.days(4),
  deadLetterQueue: { queue: dlq, maxReceiveCount: 5 },
});
Tags.of(queue).add("team", "platform");
Tags.of(queue).add("cost-center", "1234");

app.synth();
