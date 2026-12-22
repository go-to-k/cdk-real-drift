import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Trail } from "aws-cdk-lib/aws-cloudtrail";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCloudTrailRich");

const bucket = new Bucket(stack, "TrailBucket", {
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

new Trail(stack, "Trail", {
  bucket,
  trailName: "cdkrd-cloudtrail-rich",
  includeGlobalServiceEvents: true,
  isMultiRegionTrail: false,
  enableFileValidation: true,
});

app.synth();
