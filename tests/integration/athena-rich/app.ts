import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnWorkGroup } from "aws-cdk-lib/aws-athena";
import { Bucket, BucketEncryption } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAthenaRich");

const results = new Bucket(stack, "Results", {
  encryption: BucketEncryption.S3_MANAGED,
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

new CfnWorkGroup(stack, "WorkGroup", {
  name: "cdkrd-integ-athena-rich",
  description: "cdkrd athena-rich test work group",
  recursiveDeleteOption: true,
  state: "ENABLED",
  workGroupConfiguration: {
    enforceWorkGroupConfiguration: true,
    publishCloudWatchMetricsEnabled: true,
    bytesScannedCutoffPerQuery: 10_000_000,
    engineVersion: { selectedEngineVersion: "Athena engine version 3" },
    resultConfiguration: {
      outputLocation: results.s3UrlForObject("athena-results/"),
      encryptionConfiguration: { encryptionOption: "SSE_S3" },
    },
  },
  tags: [
    { key: "team", value: "platform" },
    { key: "cost-center", value: "1234" },
  ],
});

app.synth();
