import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { FilterPattern, LogGroup, MetricFilter } from "aws-cdk-lib/aws-logs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegMetricFilterRevert");

const lg = new LogGroup(stack, "Lg", { removalPolicy: RemovalPolicy.DESTROY });

new MetricFilter(stack, "Mf", {
  logGroup: lg,
  filterPattern: FilterPattern.literal('"ERROR"'),
  metricNamespace: "CdkrdRevertTest",
  metricName: "ErrorCount",
  metricValue: "1",
  defaultValue: 0,
});

app.synth();
