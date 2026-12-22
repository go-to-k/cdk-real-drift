// Pinned to us-east-1 (DLC image and AZ name).
import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnFileSystem } from "aws-cdk-lib/aws-efs";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnDeliveryStream } from "aws-cdk-lib/aws-kinesisfirehose";
import { Bucket } from "aws-cdk-lib/aws-s3";
import { CfnEndpointConfig, CfnModel } from "aws-cdk-lib/aws-sagemaker";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714Var2");

new CfnFileSystem(stack, "HuntOneZoneFs", {
  availabilityZoneName: "us-east-1a",
});

const smRole = new Role(stack, "HuntSmRole", {
  assumedBy: new ServicePrincipal("sagemaker.amazonaws.com"),
});
const model = new CfnModel(stack, "HuntSmModel", {
  executionRoleArn: smRole.roleArn,
  primaryContainer: {
    image: "683313688378.dkr.ecr.us-east-1.amazonaws.com/sagemaker-scikit-learn:1.2-1-cpu-py3",
  },
});
new CfnEndpointConfig(stack, "HuntServerlessEpc", {
  productionVariants: [
    {
      modelName: model.attrModelName,
      variantName: "AllTraffic",
      serverlessConfig: {
        maxConcurrency: 5,
        memorySizeInMb: 2048,
      },
    },
  ],
});

// No autoDeleteObjects: nothing is ever written, and its custom resource would orphan a log group.
const backupBucket = new Bucket(stack, "HuntFirehoseBackup", {
  removalPolicy: RemovalPolicy.DESTROY,
});
const fhRole = new Role(stack, "HuntFirehoseRole", {
  assumedBy: new ServicePrincipal("firehose.amazonaws.com"),
});
fhRole.addToPolicy(
  new PolicyStatement({
    actions: ["s3:AbortMultipartUpload", "s3:GetBucketLocation", "s3:GetObject", "s3:ListBucket", "s3:ListBucketMultipartUploads", "s3:PutObject"],
    resources: [backupBucket.bucketArn, `${backupBucket.bucketArn}/*`],
  }),
);
new CfnDeliveryStream(stack, "HuntHttpFirehose", {
  httpEndpointDestinationConfiguration: {
    endpointConfiguration: {
      // Firehose validates the URL at create and rejects a `.invalid` TLD; example.com passes.
      url: "https://example.com/cdkrd-hunt",
      name: "hunt-endpoint",
    },
    s3Configuration: {
      bucketArn: backupBucket.bucketArn,
      roleArn: fhRole.roleArn,
    },
  },
});

app.synth();
