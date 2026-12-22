import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnSchedule } from "aws-cdk-lib/aws-scheduler";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSchedulerRich");

const queue = new Queue(stack, "Target", { queueName: "cdkrd-scheduler-target" });
const role = new Role(stack, "SchedRole", {
  assumedBy: new ServicePrincipal("scheduler.amazonaws.com"),
});
queue.grantSendMessages(role);

new CfnSchedule(stack, "Schedule", {
  name: "cdkrd-schedule-rich",
  description: "cdkrd scheduler rich",
  state: "ENABLED",
  flexibleTimeWindow: { mode: "OFF" },
  scheduleExpression: "rate(1 hour)",
  target: { arn: queue.queueArn, roleArn: role.roleArn },
});

app.synth();
