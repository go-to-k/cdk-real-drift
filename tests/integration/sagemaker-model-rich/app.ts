import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnModel } from "aws-cdk-lib/aws-sagemaker";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSageMakerModel");

const role = new Role(stack, "ModelRole", {
  assumedBy: new ServicePrincipal("sagemaker.amazonaws.com"),
});

const XGBOOST = "683313688378.dkr.ecr.us-east-1.amazonaws.com/sagemaker-xgboost:1.7-1";
const SKLEARN = "683313688378.dkr.ecr.us-east-1.amazonaws.com/sagemaker-scikit-learn:1.2-1";

new CfnModel(stack, "Model", {
  modelName: "cdkrd-sagemaker-model-rich",
  executionRoleArn: role.roleArn,
  inferenceExecutionConfig: { mode: "Serial" },
  containers: [
    {
      containerHostname: "preprocess",
      image: SKLEARN,
      mode: "SingleModel",
      environment: { ZETA: "1", ALPHA: "2", MIKE: "3" },
    },
    {
      containerHostname: "predict",
      image: XGBOOST,
      mode: "SingleModel",
      environment: { GAMMA: "x", DELTA: "y" },
    },
  ],
});

app.synth();
