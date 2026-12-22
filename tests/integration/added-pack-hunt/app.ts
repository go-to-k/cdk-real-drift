import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnNetworkAcl, CfnVPC } from "aws-cdk-lib/aws-ec2";
import { CfnDatabase } from "aws-cdk-lib/aws-glue";
import { PublicHostedZone } from "aws-cdk-lib/aws-route53";
import { Bucket } from "aws-cdk-lib/aws-s3";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0803AddedPack");

new Bucket(stack, "PolicylessBucket", {
  bucketName: "cdkrd-hunt-addedpack-0803-x9z7q",
  removalPolicy: RemovalPolicy.DESTROY,
});

new Queue(stack, "PolicylessQueue", { queueName: "cdkrd-hunt-addedpack-0803" });

new Secret(stack, "PolicylessSecret", {
  secretName: "cdkrd-hunt-addedpack-0803",
  removalPolicy: RemovalPolicy.DESTROY,
});

// example.com / .test / .example are AWS-reserved for hosted zones; keep a non-reserved
// placeholder.
new PublicHostedZone(stack, "Zone", { zoneName: "cdkrd-hunt-0803-x9z7q.com" });

// Dedicated NACL, not the VPC default, so the out-of-band entry lands on a declared parent.
const vpc = new CfnVPC(stack, "HuntVpc", { cidrBlock: "10.99.0.0/24" });
new CfnNetworkAcl(stack, "HuntNacl", { vpcId: vpc.ref });

new CfnDatabase(stack, "HuntGlueDb", {
  catalogId: stack.account,
  databaseInput: { name: "cdkrd_hunt_addedpack_0803" },
});

app.synth();
