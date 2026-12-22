// DDB TTL (1 change/hour) and EFS ThroughputMode (1 per 24h) are excluded: AWS rate limits block
// an in-run revert.
import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnTable } from "aws-cdk-lib/aws-dynamodb";
import { CfnRepository } from "aws-cdk-lib/aws-ecr";
import { CfnEventBus } from "aws-cdk-lib/aws-events";
import { CfnStream } from "aws-cdk-lib/aws-kinesis";
import { CfnLogGroup } from "aws-cdk-lib/aws-logs";
import { CfnBucket } from "aws-cdk-lib/aws-s3";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714RevConv2");

const table = new CfnTable(stack, "Conv2Table", {
  keySchema: [{ attributeName: "pk", keyType: "HASH" }],
  attributeDefinitions: [{ attributeName: "pk", attributeType: "S" }],
  billingMode: "PAY_PER_REQUEST",
});
table.applyRemovalPolicy(RemovalPolicy.DESTROY);

new CfnBucket(stack, "Conv2Bucket", {});
new CfnLogGroup(stack, "Conv2LogGroup", {});
new CfnRepository(stack, "Conv2Repo", {});
new CfnEventBus(stack, "Conv2Bus", { name: "cdkrd-hunt0714-conv2-bus" });
new CfnStream(stack, "Conv2Stream", { shardCount: 1 });

app.synth();
