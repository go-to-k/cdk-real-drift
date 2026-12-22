import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnBroker } from "aws-cdk-lib/aws-amazonmq";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0810Mq");

// RabbitMQ rejects mq.t3.micro (ActiveMQ accepts it); new RabbitMQ brokers need m5+.
new CfnBroker(stack, "Broker", {
  brokerName: "cdkrd-0810-rabbit",
  engineType: "RABBITMQ",
  hostInstanceType: "mq.m5.large",
  deploymentMode: "SINGLE_INSTANCE",
  publiclyAccessible: true,
  autoMinorVersionUpgrade: true,
  users: [{ username: "cdkrdhunt", password: "cdkrd-hunt-0810-pw!A1" }],
});

app.synth();
