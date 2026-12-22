import { App, Stack, Tags } from "aws-cdk-lib";
import {
  CfnApplication as CfnCodeDeployApplication,
  CfnDeploymentGroup,
} from "aws-cdk-lib/aws-codedeploy";
import { CfnVPC } from "aws-cdk-lib/aws-ec2";
import { CfnTargetGroup } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { ManagedPolicy, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnParameter } from "aws-cdk-lib/aws-ssm";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntCdStyle0809");

const vpc = new CfnVPC(stack, "Vpc", { cidrBlock: "10.61.0.0/16" });
// Standalone target group (no load balancer); the UpdateDeploymentGroup targetGroupInfoList
// references it by name.
new CfnTargetGroup(stack, "Tg", {
  name: "cdkrd-hunt-tg-0809",
  protocol: "HTTP",
  port: 80,
  vpcId: vpc.ref,
  targetType: "instance",
});

const cdApp = new CfnCodeDeployApplication(stack, "CdApp", {
  applicationName: "cdkrd-hunt-cd-0809b",
  computePlatform: "Server",
});
const cdRole = new Role(stack, "CdServiceRole", {
  assumedBy: new ServicePrincipal("codedeploy.amazonaws.com"),
  managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSCodeDeployRole")],
});
// DeploymentStyle / DeploymentConfigName / LoadBalancerInfo stay undeclared on purpose.
new CfnDeploymentGroup(stack, "CdGroup", {
  applicationName: cdApp.ref,
  deploymentGroupName: "cdkrd-hunt-dg-0809b",
  serviceRoleArn: cdRole.roleArn,
});

new CfnParameter(stack, "PreParam", {
  name: "cdkrd-hunt-pval-0809",
  type: "String",
  value: "v1",
});
// Never deploy with `-c extra=1`: this must exist only in the local synth for `check
// --pre-deploy`.
if (app.node.tryGetContext("extra") === "1") {
  new CfnParameter(stack, "ExtraParam", {
    name: "cdkrd-hunt-extra-0809",
    type: "String",
    value: "x1",
  });
}

app.synth();
