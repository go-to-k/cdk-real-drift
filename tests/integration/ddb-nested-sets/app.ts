import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  AttributeType,
  Billing,
  BillingMode,
  ProjectionType,
  Table,
  TableV2,
} from "aws-cdk-lib/aws-dynamodb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDdbNestedSets");

const classic = new Table(stack, "Classic", {
  tableName: "cdkrd-integ-ddb-nested-sets-classic",
  partitionKey: { name: "pk", type: AttributeType.STRING },
  sortKey: { name: "sk", type: AttributeType.STRING },
  billingMode: BillingMode.PAY_PER_REQUEST,
  removalPolicy: RemovalPolicy.DESTROY,
});
classic.addLocalSecondaryIndex({
  indexName: "lsi1",
  sortKey: { name: "lsi1sk", type: AttributeType.NUMBER },
  projectionType: ProjectionType.INCLUDE,
  // Keep non-alphabetical: set-reorder probe.
  nonKeyAttributes: ["yankee", "bravo", "oscar", "delta"],
});
classic.addGlobalSecondaryIndex({
  indexName: "gsi1",
  partitionKey: { name: "gsi1pk", type: AttributeType.STRING },
  projectionType: ProjectionType.INCLUDE,
  nonKeyAttributes: ["zeta", "alpha", "mike", "bravo"],
});

new TableV2(stack, "Global", {
  tableName: "cdkrd-integ-ddb-nested-sets-global",
  partitionKey: { name: "pk", type: AttributeType.STRING },
  sortKey: { name: "sk", type: AttributeType.STRING },
  billing: Billing.onDemand(),
  removalPolicy: RemovalPolicy.DESTROY,
  localSecondaryIndexes: [
    {
      indexName: "lsi1",
      sortKey: { name: "lsi1sk", type: AttributeType.NUMBER },
      projectionType: ProjectionType.INCLUDE,
      nonKeyAttributes: ["sierra", "echo", "november", "alpha"],
    },
  ],
  globalSecondaryIndexes: [
    {
      indexName: "gsi1",
      partitionKey: { name: "gsi1pk", type: AttributeType.STRING },
      projectionType: ProjectionType.INCLUDE,
      nonKeyAttributes: ["quebec", "foxtrot", "tango", "golf"],
    },
  ],
});

app.synth();
