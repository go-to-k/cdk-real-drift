import { App, Stack } from "aws-cdk-lib";
import { CfnServiceLevelObjective } from "aws-cdk-lib/aws-applicationsignals";
import { CfnNotificationRule } from "aws-cdk-lib/aws-codestarnotifications";
import { Project, BuildSpec } from "aws-cdk-lib/aws-codebuild";
import { Topic } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSloNotif");

// Goal and Description are omitted on purpose so AWS fills in its defaults.
new CfnServiceLevelObjective(stack, "Slo", {
  name: "cdkrd-slo-lambda-errors",
  sli: {
    sliMetric: {
      metricDataQueries: [
        {
          id: "m1",
          returnData: true,
          metricStat: {
            metric: {
              namespace: "AWS/Lambda",
              metricName: "Errors",
              dimensions: [
                { name: "FunctionName", value: "cdkrd-slo-fn" },
                { name: "Resource", value: "cdkrd-slo-fn:live" },
              ],
            },
            period: 60,
            stat: "Sum",
          },
        },
      ],
    },
    metricThreshold: 5,
    comparisonOperator: "LessThanOrEqualTo",
  },
});

const project = new Project(stack, "Proj", {
  buildSpec: BuildSpec.fromObject({
    version: "0.2",
    phases: { build: { commands: ["echo hello"] } },
  }),
});
const topic = new Topic(stack, "NotifTopic");

new CfnNotificationRule(stack, "Notif", {
  name: "cdkrd-notif-rule",
  detailType: "BASIC",
  resource: project.projectArn,
  eventTypeIds: [
    "codebuild-project-build-state-succeeded",
    "codebuild-project-build-state-failed",
  ],
  targets: [{ targetType: "SNS", targetAddress: topic.topicArn }],
});

app.synth();
