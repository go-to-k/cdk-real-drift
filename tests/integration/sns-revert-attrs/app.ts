import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";
import { Topic, TracingConfig } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSnsRevertAttrs");

const key = new Key(stack, "TopicKey", {
  removalPolicy: RemovalPolicy.DESTROY,
  pendingWindow: undefined,
});

new Topic(stack, "Topic", {
  displayName: "cdkrd revert original",
  signatureVersion: "2",
  tracingConfig: TracingConfig.ACTIVE,
  masterKey: key,
});

app.synth();
