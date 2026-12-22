// Runtime uses new Runtime() since CDK constants get deprecated; names carry the cdkrd token for
// the log sweep.
import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Bucket } from "aws-cdk-lib/aws-s3";
import {
  Canary,
  Code,
  Runtime,
  RuntimeFamily,
  Schedule,
  Test,
} from "aws-cdk-lib/aws-synthetics";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSyntheticsRich");

const artifacts = new Bucket(stack, "CanaryArtifacts", {
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

new Canary(stack, "Canary", {
  canaryName: "cdkrd-canary",
  runtime: new Runtime("syn-nodejs-puppeteer-16.1", RuntimeFamily.NODEJS),
  artifactsBucketLocation: { bucket: artifacts },
  schedule: Schedule.rate(Duration.hours(1)),
  test: Test.custom({
    handler: "index.handler",
    code: Code.fromInline(
      "exports.handler = async function () { return 'cdkrd canary ok'; };"
    ),
  }),
});

app.synth();
