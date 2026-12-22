import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  BlockPublicAccess,
  Bucket,
  BucketEncryption,
  ObjectLockRetention,
} from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegS3ObjectLock");

new Bucket(stack, "Locked", {
  // Object Lock implies versioning, but it is declared explicitly to exercise the round-trip.
  versioned: true,
  objectLockEnabled: true,
  objectLockDefaultRetention: ObjectLockRetention.governance(Duration.days(30)),
  encryption: BucketEncryption.S3_MANAGED,
  bucketKeyEnabled: false,
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  enforceSSL: true,
  // No autoDeleteObjects: the bucket stays empty, and its custom resource would orphan a log
  // group.
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
