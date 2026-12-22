import { App, Duration, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";
import { Stream, StreamEncryption, StreamMode } from "aws-cdk-lib/aws-kinesis";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegKinesisRich");

const key = new Key(stack, "StreamKey", {
  enableKeyRotation: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const stream = new Stream(stack, "Events", {
  streamMode: StreamMode.PROVISIONED,
  shardCount: 2,
  retentionPeriod: Duration.hours(48),
  encryption: StreamEncryption.KMS,
  encryptionKey: key,
});
Tags.of(stream).add("team", "platform");
Tags.of(stream).add("cost-center", "1234");

app.synth();
