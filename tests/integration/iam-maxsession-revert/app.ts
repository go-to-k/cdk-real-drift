// MaxSessionDuration must stay undeclared: the test proves revert restores the 3600 default.
import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIamMaxSession");
new Role(stack, "TestRole", {
  assumedBy: new ServicePrincipal("ec2.amazonaws.com"),
  description: "cdk-real-drift IAM MaxSessionDuration revert integ role",
});

app.synth();
