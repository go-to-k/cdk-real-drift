// The CA bundle must be in S3 before deploy; set CDKRD_HUNT_TS_BUCKET/KEY for deploy and every
// cdkrd run.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnTrustStore } from "aws-cdk-lib/aws-elasticloadbalancingv2";

const bucket = process.env.CDKRD_HUNT_TS_BUCKET;
const key = process.env.CDKRD_HUNT_TS_KEY ?? "ca-bundle.pem";
if (!bucket) throw new Error("CDKRD_HUNT_TS_BUCKET must be set (see verify.sh)");

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntTrustStore0712c");

new CfnTrustStore(stack, "TrustStore", {
  name: "cdkrd-hunt-truststore-0712c",
  caCertificatesBundleS3Bucket: bucket,
  caCertificatesBundleS3Key: key,
});

app.synth();
