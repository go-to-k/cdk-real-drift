import { App, Stack } from "aws-cdk-lib";
import { FilterPattern, LogGroup, MetricFilter } from "aws-cdk-lib/aws-logs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegMetricFilter");
const lg = new LogGroup(stack, "Lg");
new MetricFilter(stack, "Mf", {
  logGroup: lg,
  metricNamespace: "CdkrdInteg",
  metricName: "Errors",
  filterPattern: FilterPattern.literal("ERROR"),
});
app.synth();
