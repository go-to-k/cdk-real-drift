import { App, Stack } from "aws-cdk-lib";
import { CfnBroker } from "aws-cdk-lib/aws-amazonmq";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAmazonMqVersionReadGap");

new CfnBroker(stack, "Broker", {
  brokerName: "cdkrd-mq-version",
  engineType: "ACTIVEMQ",
  engineVersion: "5.18", // Partial on purpose: Amazon MQ reads it back expanded ("5.18.4").
  hostInstanceType: "mq.t3.micro",
  deploymentMode: "SINGLE_INSTANCE",
  publiclyAccessible: true,
  autoMinorVersionUpgrade: true,
  users: [{ username: "cdkrdadmin", password: "CdkrdTestPassword123" }],
});

app.synth();
