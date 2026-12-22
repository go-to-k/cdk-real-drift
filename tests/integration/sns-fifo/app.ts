import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";
import { Topic } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSnsFifo");

const key = new Key(stack, "TopicKey", {
  enableKeyRotation: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const topic = new Topic(stack, "Events", {
  fifo: true,
  contentBasedDeduplication: true,
  masterKey: key,
});
Tags.of(topic).add("team", "platform");
Tags.of(topic).add("cost-center", "1234");

app.synth();
