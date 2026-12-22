import { App, Stack } from "aws-cdk-lib";
import { CfnAnomalyDetector } from "aws-cdk-lib/aws-cloudwatch";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCwAnomaly");

new CfnAnomalyDetector(stack, "Detector", {
  singleMetricAnomalyDetector: {
    namespace: "AWS/Lambda",
    metricName: "Errors",
    stat: "Sum",
    dimensions: [{ name: "FunctionName", value: "cdkrd-integ-anomaly-fn" }],
  },
  configuration: {
    metricTimeZone: "Asia/Tokyo",
    // CFn Range format is zone-less UTC; the schema rejects a trailing Z.
    excludedTimeRanges: [
      { startTime: "2026-12-24T00:00:00", endTime: "2026-12-26T00:00:00" },
    ],
  },
});

// Label is declared on purpose: DescribeAnomalyDetectors never echoes it back.
new CfnAnomalyDetector(stack, "MetricMath", {
  metricMathAnomalyDetector: {
    metricDataQueries: [
      {
        id: "m1",
        metricStat: {
          metric: {
            namespace: "AWS/SQS",
            metricName: "NumberOfMessagesSent",
            dimensions: [{ name: "QueueName", value: "cdkrd-integ-anomaly-q" }],
          },
          period: 300,
          stat: "Sum",
        },
        returnData: false,
      },
      { id: "e1", expression: "m1/300", label: "send rate", returnData: true },
    ],
  },
});

app.synth();
