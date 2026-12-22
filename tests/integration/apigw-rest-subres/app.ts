import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  CfnDocumentationPart,
  JsonSchemaType,
  JsonSchemaVersion,
  MockIntegration,
  PassthroughBehavior,
  RestApi,
} from "aws-cdk-lib/aws-apigateway";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegApigwRestSubres");

const api = new RestApi(stack, "Api", {
  restApiName: "cdkrd-rest-subres",
});
api.applyRemovalPolicy(RemovalPolicy.DESTROY);

// The RestApi needs a method to deploy a usable stage.
api.root.addMethod(
  "GET",
  new MockIntegration({
    integrationResponses: [{ statusCode: "200" }],
    passthroughBehavior: PassthroughBehavior.NEVER,
    requestTemplates: { "application/json": '{"statusCode": 200}' },
  }),
  { methodResponses: [{ statusCode: "200" }] },
);

api.addRequestValidator("Validator", {
  requestValidatorName: "cdkrd-validator",
  validateRequestBody: true,
  validateRequestParameters: true,
});

api.addModel("Model", {
  modelName: "cdkrdModel",
  contentType: "application/json",
  schema: {
    schema: JsonSchemaVersion.DRAFT4,
    title: "cdkrdModel",
    type: JsonSchemaType.OBJECT,
    properties: { id: { type: JsonSchemaType.STRING } },
  },
});

new CfnDocumentationPart(stack, "DocPart", {
  restApiId: api.restApiId,
  location: { type: "API" },
  properties: JSON.stringify({ description: "cdkrd doc part" }),
});

app.synth();
