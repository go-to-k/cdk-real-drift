// The image URI is region-specific, so this fixture is pinned to us-east-1.
import { App, Stack, Tags } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnEndpointConfig, CfnModel } from "aws-cdk-lib/aws-sagemaker";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegSmEpcMin");

const role = new Role(stack, "HuntSmRole", {
  assumedBy: new ServicePrincipal("sagemaker.amazonaws.com"),
});

const model = new CfnModel(stack, "HuntModel", {
  executionRoleArn: role.roleArn,
  primaryContainer: {
    image: "683313688378.dkr.ecr.us-east-1.amazonaws.com/sagemaker-scikit-learn:1.2-1-cpu-py3",
  },
});

new CfnEndpointConfig(stack, "HuntEpc", {
  productionVariants: [
    {
      modelName: model.attrModelName,
      variantName: "AllTraffic",
      instanceType: "ml.t2.medium",
      initialInstanceCount: 1,
    },
  ],
});
