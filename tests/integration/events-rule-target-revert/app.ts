import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Rule, Schedule } from "aws-cdk-lib/aws-events";
import { SnsTopic, SqsQueue } from "aws-cdk-lib/aws-events-targets";
import { Topic } from "aws-cdk-lib/aws-sns";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEventsRuleTargetRevert");

const topic = new Topic(stack, "Topic");
const queue = new Queue(stack, "Queue", { removalPolicy: RemovalPolicy.DESTROY });

new Rule(stack, "Rule", {
  schedule: Schedule.rate(Duration.hours(1)),
  targets: [new SnsTopic(topic), new SqsQueue(queue)],
});

app.synth();
