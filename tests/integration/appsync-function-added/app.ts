import { App, Stack } from "aws-cdk-lib";
import {
  AppsyncFunction,
  Code,
  Definition,
  FunctionRuntime,
  GraphqlApi,
} from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkrdIntegAppSyncFunctionAdded");

const api = new GraphqlApi(stack, "Api", {
  name: "cdkrd-integ-appsync-fn",
  definition: Definition.fromFile("schema.graphql"),
});

const ds = api.addNoneDataSource("Ds");

new AppsyncFunction(stack, "DeclaredFn", {
  api,
  dataSource: ds,
  name: "declaredFn",
  runtime: FunctionRuntime.JS_1_0_0,
  code: Code.fromInline(
    "export function request(){return {};} export function response(ctx){return ctx.result;}"
  ),
});

app.synth();
