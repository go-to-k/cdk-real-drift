import { App, Stack } from "aws-cdk-lib";
import { Definition, GraphqlApi } from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkrdIntegAppSyncDataSourceAdded");

const api = new GraphqlApi(stack, "Api", {
  name: "cdkrd-integ-appsync",
  definition: Definition.fromFile("schema.graphql"),
});

api.addNoneDataSource("DeclaredDs", { name: "DeclaredDs" });

app.synth();
