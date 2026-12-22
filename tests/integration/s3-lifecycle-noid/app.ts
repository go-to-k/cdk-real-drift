import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Bucket, StorageClass } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegS3LifecycleNoid");

const bucket = new Bucket(stack, "Data", {
  versioned: true,
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

// No rule ids on purpose, in an order unlikely to match the sort order of AWS's generated Ids.
bucket.addLifecycleRule({
  prefix: "zeta/",
  transitions: [{ storageClass: StorageClass.INFREQUENT_ACCESS, transitionAfter: Duration.days(30) }],
  expiration: Duration.days(365),
});
bucket.addLifecycleRule({
  prefix: "alpha/",
  abortIncompleteMultipartUploadAfter: Duration.days(7),
});
bucket.addLifecycleRule({
  prefix: "mike/",
  noncurrentVersionTransitions: [
    { storageClass: StorageClass.GLACIER, transitionAfter: Duration.days(90) },
  ],
  noncurrentVersionExpiration: Duration.days(180),
});

app.synth();
