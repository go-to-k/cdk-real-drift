import { App, Stack } from "aws-cdk-lib";
import { RestApi } from "aws-cdk-lib/aws-apigateway";

const app = new App();
const stack = new Stack(app, "CdkrdIntegApigwAdded");
const api = new RestApi(stack, "Api", { deployOptions: { stageName: "prod" } });
api.root.addMethod("GET"); // Declared root method is the false-positive guard: it must not be reported as added.
api.root.addResource("scoring").addMethod("POST");
app.synth();
