import { App, Stack, Tags } from "aws-cdk-lib";
import { AttributeType, CfnTable, StreamViewType } from "aws-cdk-lib/aws-dynamodb";
import { PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnStream } from "aws-cdk-lib/aws-kinesis";
import { CfnEventSourceMapping, CfnFunction } from "aws-cdk-lib/aws-lambda";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714Esm");

const table = new CfnTable(stack, "HuntEsmTable", {
  keySchema: [{ attributeName: "pk", keyType: "HASH" }],
  attributeDefinitions: [{ attributeName: "pk", attributeType: AttributeType.STRING }],
  billingMode: "PAY_PER_REQUEST",
  streamSpecification: { streamViewType: StreamViewType.NEW_IMAGE },
});
const kstream = new CfnStream(stack, "HuntEsmStream", {
  shardCount: 1,
});

const role = new Role(stack, "HuntEsmRole", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
});
// ESM creation validates that the role can read the source stream.
role.addToPolicy(
  new PolicyStatement({
    actions: [
      "dynamodb:GetRecords",
      "dynamodb:GetShardIterator",
      "dynamodb:DescribeStream",
      "dynamodb:ListStreams",
      "kinesis:GetRecords",
      "kinesis:GetShardIterator",
      "kinesis:DescribeStream",
      "kinesis:DescribeStreamSummary",
      "kinesis:ListShards",
      "kinesis:ListStreams",
      "kinesis:SubscribeToShard",
    ],
    resources: ["*"],
  }),
);
const fn = new CfnFunction(stack, "HuntEsmFn", {
  code: { zipFile: "exports.handler = async () => {};" },
  handler: "index.handler",
  runtime: "nodejs20.x",
  role: role.roleArn,
});
fn.node.addDependency(role.node.defaultChild!);

const ddbEsm = new CfnEventSourceMapping(stack, "HuntDdbEsm", {
  functionName: fn.ref,
  eventSourceArn: table.attrStreamArn,
  startingPosition: "LATEST",
});
ddbEsm.node.addDependency(role);
const kinesisEsm = new CfnEventSourceMapping(stack, "HuntKinesisEsm", {
  functionName: fn.ref,
  eventSourceArn: kstream.attrArn,
  startingPosition: "LATEST",
});
kinesisEsm.node.addDependency(role);

app.synth();
