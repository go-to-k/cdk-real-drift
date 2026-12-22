import { App, Stack } from "aws-cdk-lib";
import { CfnApi, CfnStage } from "aws-cdk-lib/aws-apigatewayv2";

const app = new App();
const stack = new Stack(app, "CdkrdIntegApiGwV2StageAdded");

// No autoDeploy on purpose: it churns the stage's DeploymentId and confounds `added`.
const api = new CfnApi(stack, "Api", { name: "cdkrd-integ-v2-stage", protocolType: "HTTP" });
new CfnStage(stack, "DeclaredStage", { apiId: api.ref, stageName: "prod" });

app.synth();
