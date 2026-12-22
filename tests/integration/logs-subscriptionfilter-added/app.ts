// DESTROY is required (LogGroup defaults to RETAIN). CloudWatch Logs allows only 2 subscription
// filters per log group.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Code, Function as LambdaFn, Runtime } from "aws-cdk-lib/aws-lambda";
import { FilterPattern, LogGroup, SubscriptionFilter } from "aws-cdk-lib/aws-logs";
import { LambdaDestination } from "aws-cdk-lib/aws-logs-destinations";

const app = new App();
const stack = new Stack(app, "CdkrdIntegLogsSubscriptionFilterAdded");

const fn = new LambdaFn(stack, "Dest", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => {};"),
});

const logGroup = new LogGroup(stack, "Lg", {
  removalPolicy: RemovalPolicy.DESTROY,
});

new SubscriptionFilter(stack, "DeclaredSub", {
  logGroup,
  destination: new LambdaDestination(fn),
  filterPattern: FilterPattern.allEvents(),
});

app.synth();
