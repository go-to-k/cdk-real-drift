import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Stream, StreamMode } from "aws-cdk-lib/aws-kinesis";
import { FilterPattern, LogGroup, SubscriptionFilter } from "aws-cdk-lib/aws-logs";
import { KinesisDestination } from "aws-cdk-lib/aws-logs-destinations";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLogsSubscriptionfilterRich");

const logGroup = new LogGroup(stack, "AppLogs", {
  removalPolicy: RemovalPolicy.DESTROY,
});

const stream = new Stream(stack, "Sink", {
  streamMode: StreamMode.ON_DEMAND,
});

new SubscriptionFilter(stack, "Filter", {
  logGroup,
  destination: new KinesisDestination(stream),
  // The internal spacing is intentional: it probes whether AWS normalizes whitespace in
  // FilterPattern.
  filterPattern: FilterPattern.literal('{ $.level = "ERROR" || $.level = "WARN" }'),
  filterName: "cdkrd-errors",
});

app.synth();
