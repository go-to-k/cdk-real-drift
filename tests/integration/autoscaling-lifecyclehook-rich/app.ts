import { App, Stack } from "aws-cdk-lib";
import { AutoScalingGroup, CfnLifecycleHook } from "aws-cdk-lib/aws-autoscaling";
import {
  InstanceClass,
  InstanceSize,
  InstanceType,
  LaunchTemplate,
  MachineImage,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAutoScalingLifecycleHookRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

// New accounts cannot create launch configurations; the ASG must use a launch template.
const launchTemplate = new LaunchTemplate(stack, "Lt", {
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: MachineImage.latestAmazonLinux2023(),
});

const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  launchTemplate,
  minCapacity: 0,
  maxCapacity: 1,
});

new CfnLifecycleHook(stack, "Hook", {
  autoScalingGroupName: asg.autoScalingGroupName,
  lifecycleHookName: "cdkrd-launch-hook",
  lifecycleTransition: "autoscaling:EC2_INSTANCE_LAUNCHING",
  defaultResult: "CONTINUE",
  heartbeatTimeout: 300,
});

app.synth();
