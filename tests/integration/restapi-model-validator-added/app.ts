import { App, Stack } from "aws-cdk-lib";
import {
  JsonSchemaType,
  JsonSchemaVersion,
  RestApi,
} from "aws-cdk-lib/aws-apigateway";

const app = new App();
const stack = new Stack(app, "CdkrdIntegRestApiModelValidatorAdded");
const api = new RestApi(stack, "Api");
api.root.addMethod("GET");
api.addModel("DeclaredModel", {
  contentType: "application/json",
  schema: {
    schema: JsonSchemaVersion.DRAFT4,
    title: "decl",
    type: JsonSchemaType.OBJECT,
  },
});
api.addRequestValidator("DeclaredValidator", { validateRequestBody: true });
app.synth();
