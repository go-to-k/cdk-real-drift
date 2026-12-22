import { App, Stack } from "aws-cdk-lib";
import { CfnService } from "aws-cdk-lib/aws-apprunner";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAppRunnerServiceRich");

new CfnService(stack, "Service", {
  serviceName: "cdkrd-apprunner-rich",
  sourceConfiguration: {
    autoDeploymentsEnabled: false,
    imageRepository: {
      imageIdentifier: "public.ecr.aws/aws-containers/hello-app-runner:latest",
      imageRepositoryType: "ECR_PUBLIC",
      imageConfiguration: {
        port: "8000",
      },
    },
  },
  instanceConfiguration: {
    cpu: "1024",
    memory: "2048",
  },
});

app.synth();
