import { App, Stack } from "aws-cdk-lib";
import { MockIntegration, RestApi } from "aws-cdk-lib/aws-apigateway";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegApigwMethod");
const api = new RestApi(stack, "Api", { cloudWatchRole: false });
// PassthroughBehavior / ContentHandling / SelectionPattern must stay undeclared.
api.root.addMethod(
  "GET",
  new MockIntegration({
    requestTemplates: { "application/json": '{"statusCode": 200}' },
    integrationResponses: [{ statusCode: "200" }],
  }),
  { methodResponses: [{ statusCode: "200" }] }
);
app.synth();
