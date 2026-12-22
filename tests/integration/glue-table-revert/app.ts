import { App, Stack } from "aws-cdk-lib";
import { CfnDatabase, CfnTable } from "aws-cdk-lib/aws-glue";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlueTableRevert");

new CfnDatabase(stack, "Db", {
  catalogId: stack.account,
  databaseInput: { name: "cdkrd_revert_db" },
});

const tbl = new CfnTable(stack, "Tbl", {
  catalogId: stack.account,
  databaseName: "cdkrd_revert_db",
  tableInput: {
    name: "cdkrd_revert_table",
    description: "declared table description",
    tableType: "EXTERNAL_TABLE",
    parameters: { classification: "json" },
    storageDescriptor: {
      location: "s3://cdkrd-revert-placeholder/data/",
      columns: [{ name: "id", type: "string" }],
    },
  },
});
tbl.addDependency(stack.node.findChild("Db") as CfnDatabase);

app.synth();
