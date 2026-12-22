import { App, Stack } from "aws-cdk-lib";
import { GatewayResponse, ResponseType, RestApi } from "aws-cdk-lib/aws-apigateway";

const app = new App();
const stack = new Stack(app, "CdkrdIntegRestApiGatewayResponseAdded");
const api = new RestApi(stack, "Api");
api.root.addMethod("GET");
new GatewayResponse(stack, "DeclaredGr", {
  restApi: api,
  type: ResponseType.DEFAULT_4XX,
  statusCode: "444",
});
app.synth();
