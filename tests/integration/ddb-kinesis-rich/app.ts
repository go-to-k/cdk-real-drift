import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  AttributeType,
  BillingMode,
  Table,
} from "aws-cdk-lib/aws-dynamodb";
import { Stream, StreamMode } from "aws-cdk-lib/aws-kinesis";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDdbKinesisRich");

const kstream = new Stream(stack, "KStream", {
  streamMode: StreamMode.ON_DEMAND,
});

new Table(stack, "Table", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  sortKey: { name: "sk", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  kinesisStream: kstream,
  pointInTimeRecovery: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
