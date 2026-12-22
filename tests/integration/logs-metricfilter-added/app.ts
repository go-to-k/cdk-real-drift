// DESTROY is required: LogGroup defaults to RETAIN. Deleting the group also removes its metric
// filters.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { FilterPattern, LogGroup, MetricFilter } from "aws-cdk-lib/aws-logs";

const app = new App();
const stack = new Stack(app, "CdkrdIntegLogsMetricFilterAdded");

const logGroup = new LogGroup(stack, "Lg", {
  removalPolicy: RemovalPolicy.DESTROY,
});

new MetricFilter(stack, "DeclaredMf", {
  logGroup,
  metricNamespace: "cdkrd/integ",
  metricName: "Declared",
  filterPattern: FilterPattern.literal('"declared"'),
});

app.synth();
