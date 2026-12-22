import { App, Stack } from "aws-cdk-lib";
import { RestApi, TokenAuthorizer } from "aws-cdk-lib/aws-apigateway";
import { Code, Function as Fn, Runtime } from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkrdIntegRestApiAuthorizerAdded");
const api = new RestApi(stack, "Api");
const authFn = new Fn(stack, "AuthFn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler=async()=>({})"),
});
const authorizer = new TokenAuthorizer(stack, "DeclaredAuth", { handler: authFn });
// Attach to a method: an unattached authorizer may not be provisioned.
api.root.addMethod("GET", undefined, { authorizer });
app.synth();
