import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnComputeEnvironment } from "aws-cdk-lib/aws-batch";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";
import { CfnLaunchTemplate } from "aws-cdk-lib/aws-ec2";
import { CfnDeliveryStream } from "aws-cdk-lib/aws-kinesisfirehose";
import { CfnJob } from "aws-cdk-lib/aws-glue";
import { ManagedPolicy, PolicyDocument, PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnStream } from "aws-cdk-lib/aws-kinesis";
import { CfnLogGroup } from "aws-cdk-lib/aws-logs";
import { CfnParameter } from "aws-cdk-lib/aws-ssm";
import { CfnSubscription, Topic } from "aws-cdk-lib/aws-sns";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0803VarPack");

const containerDefs = [
  { name: "app", image: "public.ecr.aws/docker/library/busybox:latest", essential: true },
];
new CfnTaskDefinition(stack, "ArmTaskDef", {
  family: "cdkrd-hunt-arm-0803",
  requiresCompatibilities: ["FARGATE"],
  cpu: "256",
  memory: "512",
  networkMode: "awsvpc",
  runtimePlatform: { cpuArchitecture: "ARM64", operatingSystemFamily: "LINUX" },
  containerDefinitions: containerDefs,
});
new CfnTaskDefinition(stack, "BareTaskDef", {
  family: "cdkrd-hunt-bare-0803",
  requiresCompatibilities: ["FARGATE"],
  cpu: "256",
  memory: "512",
  networkMode: "awsvpc",
  containerDefinitions: containerDefs,
});

const topic = new Topic(stack, "HuntTopic", { topicName: "cdkrd-hunt-varpack-0803" });
new CfnSubscription(stack, "EmailSub", {
  topicArn: topic.topicArn,
  protocol: "email",
  endpoint: "cdkrd-test@example.com",
});

new CfnParameter(stack, "ListParam", {
  name: "cdkrd-hunt-varpack-0803-list",
  type: "StringList",
  value: "alpha,beta,gamma",
});

new CfnLaunchTemplate(stack, "SpotLt", {
  launchTemplateName: "cdkrd-hunt-varpack-0803-lt",
  launchTemplateData: {
    instanceType: "t3.nano",
    instanceMarketOptions: { marketType: "spot" },
  },
});

// An UNMANAGED compute environment requires ServiceRole; there is no service-linked-role fallback.
const batchRole = new Role(stack, "BatchServiceRole", {
  assumedBy: new ServicePrincipal("batch.amazonaws.com"),
  managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSBatchServiceRole")],
});
new CfnComputeEnvironment(stack, "UnmanagedCe", {
  computeEnvironmentName: "cdkrd-hunt-varpack-0803-ce",
  type: "UNMANAGED",
  serviceRole: batchRole.roleArn,
});

new CfnLogGroup(stack, "DeliveryLg", {
  logGroupName: "cdkrd-hunt-varpack-0803-delivery",
  logGroupClass: "DELIVERY",
});

const glueRole = new Role(stack, "GlueRole", {
  assumedBy: new ServicePrincipal("glue.amazonaws.com"),
});
new CfnJob(stack, "StreamingJob", {
  name: "cdkrd-hunt-varpack-0803-streaming",
  role: glueRole.roleArn,
  command: {
    name: "gluestreaming",
    scriptLocation: "s3://cdkrd-hunt-varpack-0803-nonexistent/script.py",
  },
});

const srcStream = new CfnStream(stack, "SrcStream", {
  name: "cdkrd-hunt-varpack-0803-src",
  shardCount: 1,
});
const destBucket = new Bucket(stack, "FirehoseDest", {
  bucketName: "cdkrd-hunt-varpack-0803-x9z7q",
  removalPolicy: RemovalPolicy.DESTROY,
});
// Firehose validates role permissions at create; inline policies avoid the grant() attachment
// race.
const fhRole = new Role(stack, "FirehoseRole", {
  assumedBy: new ServicePrincipal("firehose.amazonaws.com"),
  inlinePolicies: {
    access: new PolicyDocument({
      statements: [
        new PolicyStatement({
          actions: ["s3:AbortMultipartUpload", "s3:GetBucketLocation", "s3:GetObject", "s3:ListBucket", "s3:ListBucketMultipartUploads", "s3:PutObject"],
          resources: [destBucket.bucketArn, `${destBucket.bucketArn}/*`],
        }),
        new PolicyStatement({
          actions: ["kinesis:DescribeStream", "kinesis:GetShardIterator", "kinesis:GetRecords", "kinesis:ListShards"],
          resources: [srcStream.attrArn],
        }),
      ],
    }),
  },
});
new CfnDeliveryStream(stack, "KinesisSourced", {
  deliveryStreamName: "cdkrd-hunt-varpack-0803-fh",
  deliveryStreamType: "KinesisStreamAsSource",
  kinesisStreamSourceConfiguration: {
    kinesisStreamArn: srcStream.attrArn,
    roleArn: fhRole.roleArn,
  },
  extendedS3DestinationConfiguration: {
    bucketArn: destBucket.bucketArn,
    roleArn: fhRole.roleArn,
  },
});

app.synth();
