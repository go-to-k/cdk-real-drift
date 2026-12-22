// Recorder and delivery channel are region singletons: verify.sh must abort if either already
// exists.
import { App, type CfnResource, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  CfnConfigurationRecorder,
  CfnDeliveryChannel,
} from "aws-cdk-lib/aws-config";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import {
  BlockPublicAccess,
  Bucket,
  BucketEncryption,
} from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegConfigRecorder");

const bucket = new Bucket(stack, "DeliveryBucket", {
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
  encryption: BucketEncryption.S3_MANAGED,
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

const role = new Role(stack, "RecorderRole", {
  assumedBy: new ServicePrincipal("config.amazonaws.com"),
  managedPolicies: [
    { managedPolicyArn: "arn:aws:iam::aws:policy/service-role/AWS_ConfigRole" },
  ],
});

const account = Stack.of(stack).account;
bucket.addToResourcePolicy(
  new PolicyStatement({
    sid: "AWSConfigBucketPermissionsCheck",
    principals: [new ServicePrincipal("config.amazonaws.com")],
    actions: ["s3:GetBucketAcl", "s3:ListBucket"],
    resources: [bucket.bucketArn],
  }),
);
bucket.addToResourcePolicy(
  new PolicyStatement({
    sid: "AWSConfigBucketDelivery",
    principals: [new ServicePrincipal("config.amazonaws.com")],
    actions: ["s3:PutObject"],
    resources: [`${bucket.bucketArn}/AWSLogs/${account}/Config/*`],
    conditions: {
      StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" },
    },
  }),
);

const recorder = new CfnConfigurationRecorder(stack, "Recorder", {
  roleArn: role.roleArn,
  recordingGroup: {
    allSupported: false,
    includeGlobalResourceTypes: false,
    resourceTypes: ["AWS::S3::Bucket"],
  },
});

const channel = new CfnDeliveryChannel(stack, "Channel", {
  s3BucketName: bucket.bucketName,
});

// No recorder<->channel dependency (create deadlocks); both depend only on the bucket policy.
const bucketPolicy = bucket.policy;
if (bucketPolicy) {
  recorder.addDependency(bucketPolicy.node.defaultChild as CfnResource);
  channel.addDependency(bucketPolicy.node.defaultChild as CfnResource);
}

app.synth();
