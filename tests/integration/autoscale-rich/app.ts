import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAutoScaleRich");

const table = new Table(stack, "Table", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  billingMode: BillingMode.PROVISIONED,
  readCapacity: 5,
  writeCapacity: 5,
  removalPolicy: RemovalPolicy.DESTROY,
});

const readScaling = table.autoScaleReadCapacity({ minCapacity: 5, maxCapacity: 50 });
readScaling.scaleOnUtilization({ targetUtilizationPercent: 70 });

const writeScaling = table.autoScaleWriteCapacity({ minCapacity: 5, maxCapacity: 50 });
writeScaling.scaleOnUtilization({ targetUtilizationPercent: 70 });

app.synth();
