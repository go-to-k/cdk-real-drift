// Use L1 CfnOIDCProvider so the native CFn type is exercised; the L2 is custom-resource-backed.
import { App, Stack } from "aws-cdk-lib";
import {
  CfnInstanceProfile,
  CfnOIDCProvider,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIamIdentityRich");

new CfnOIDCProvider(stack, "GitHubOidc", {
  url: "https://token.actions.githubusercontent.com",
  clientIdList: ["sts.amazonaws.com"],
  thumbprintList: ["6938fd4d98bab03faadb97b34396831e3780aea1"],
});

const instanceRole = new Role(stack, "InstanceRole", {
  assumedBy: new ServicePrincipal("ec2.amazonaws.com"),
  description: "cdk-real-drift instance-profile integration test role",
});
new CfnInstanceProfile(stack, "InstanceProfile", {
  roles: [instanceRole.roleName],
});

app.synth();
