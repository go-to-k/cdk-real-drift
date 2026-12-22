import { App, Stack } from "aws-cdk-lib";
import { Definition, GraphqlApi, MappingTemplate } from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkrdIntegAppSyncResolverAdded");

const api = new GraphqlApi(stack, "Api", {
  name: "cdkrd-integ-appsync-resolver",
  definition: Definition.fromFile("schema.graphql"),
});

const ds = api.addNoneDataSource("DeclaredDs", { name: "DeclaredDs" });

ds.createResolver("PingResolver", {
  typeName: "Query",
  fieldName: "ping",
  requestMappingTemplate: MappingTemplate.fromString(
    '{"version":"2018-05-29","payload":{}}',
  ),
  responseMappingTemplate: MappingTemplate.fromString("$util.toJson($ctx.result)"),
});

app.synth();
