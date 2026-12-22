import { App, Stack } from "aws-cdk-lib";
import { CfnTable } from "aws-cdk-lib/aws-dynamodb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDdbGsiProjection");

new CfnTable(stack, "Table", {
  tableName: "cdkrd-integ-ddb-gsi-projection",
  billingMode: "PAY_PER_REQUEST",
  attributeDefinitions: [
    { attributeName: "pk", attributeType: "S" },
    { attributeName: "sk", attributeType: "S" },
    { attributeName: "gsipk", attributeType: "S" },
  ],
  keySchema: [
    { attributeName: "pk", keyType: "HASH" },
    { attributeName: "sk", keyType: "RANGE" },
  ],
  globalSecondaryIndexes: [
    {
      indexName: "gsi1",
      keySchema: [{ attributeName: "gsipk", keyType: "HASH" }],
      projection: {
        projectionType: "INCLUDE",
        // Keep non-alphabetical: set-reorder probe.
        nonKeyAttributes: ["zeta", "alpha", "mike", "bravo"],
      },
    },
  ],
});

app.synth();
