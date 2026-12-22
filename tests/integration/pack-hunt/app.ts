import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnAlarm, CfnCompositeAlarm, CfnDashboard } from "aws-cdk-lib/aws-cloudwatch";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnFunction } from "aws-cdk-lib/aws-lambda";
import { Code, LayerVersion } from "aws-cdk-lib/aws-lambda";
import { CfnPipe } from "aws-cdk-lib/aws-pipes";
import { CfnTopic } from "aws-cdk-lib/aws-sns";
import { CfnQueue } from "aws-cdk-lib/aws-sqs";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714Pack");

new LayerVersion(stack, "HuntLayer", {
  code: Code.fromAsset("layer-src"),
});

const fnRole = new Role(stack, "HuntArmRole", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
});
new CfnFunction(stack, "HuntArmFn", {
  code: { zipFile: "exports.handler = async () => {};" },
  handler: "index.handler",
  runtime: "nodejs20.x",
  architectures: ["arm64"],
  role: fnRole.roleArn,
});

new CfnDashboard(stack, "HuntDashboard", {
  dashboardBody: JSON.stringify({
    widgets: [
      {
        type: "text",
        x: 0,
        y: 0,
        width: 6,
        height: 3,
        properties: { markdown: "cdkrd hunt" },
      },
    ],
  }),
});

const alarm = new CfnAlarm(stack, "HuntAlarm", {
  alarmName: "CdkrdHunt0714PackChild",
  comparisonOperator: "GreaterThanThreshold",
  evaluationPeriods: 1,
  metricName: "NumberOfObjects",
  namespace: "AWS/S3",
  period: 86400,
  statistic: "Average",
  threshold: 100000,
});
const composite = new CfnCompositeAlarm(stack, "HuntComposite", {
  alarmName: "CdkrdHunt0714PackComposite",
  alarmRule: `ALARM("${alarm.alarmName}")`,
});
composite.addDependency(alarm);

new CfnTopic(stack, "HuntFifoTopic", {
  topicName: "CdkrdHunt0714Pack.fifo",
  fifoTopic: true,
});

const srcQueue = new CfnQueue(stack, "HuntPipeSrc", {});
const dstQueue = new CfnQueue(stack, "HuntPipeDst", {});
const pipeRole = new Role(stack, "HuntPipeRole", {
  assumedBy: new ServicePrincipal("pipes.amazonaws.com"),
});
pipeRole.addToPolicy(
  new PolicyStatement({
    actions: [
      "sqs:ReceiveMessage",
      "sqs:DeleteMessage",
      "sqs:GetQueueAttributes",
      "sqs:SendMessage",
    ],
    resources: [srcQueue.attrArn, dstQueue.attrArn],
  }),
);
const pipe = new CfnPipe(stack, "HuntPipe", {
  roleArn: pipeRole.roleArn,
  source: srcQueue.attrArn,
  target: dstQueue.attrArn,
});
pipe.node.addDependency(pipeRole);

app.synth();
