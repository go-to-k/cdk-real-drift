import { App, Stack } from "aws-cdk-lib";
import {
  Vpc,
  InstanceType,
  InstanceClass,
  InstanceSize,
  MachineImage,
  SubnetType,
  LaunchTemplate,
} from "aws-cdk-lib/aws-ec2";
import { AutoScalingGroup, CfnAutoScalingGroup } from "aws-cdk-lib/aws-autoscaling";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAsgLifecycleHookInline");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});
const launchTemplate = new LaunchTemplate(stack, "Lt", {
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: MachineImage.latestAmazonLinux2023(),
});
const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  launchTemplate,
  minCapacity: 0,
  maxCapacity: 2,
  desiredCapacity: 0,
});

const cfnAsg = asg.node.defaultChild as CfnAutoScalingGroup;
// Declared non-alphabetically by LifecycleHookName on purpose (reorder probe).
cfnAsg.lifecycleHookSpecificationList = [
  {
    lifecycleHookName: "zeta-terminate",
    lifecycleTransition: "autoscaling:EC2_INSTANCE_TERMINATING",
    defaultResult: "CONTINUE",
    heartbeatTimeout: 300,
  },
  {
    lifecycleHookName: "alpha-launch",
    lifecycleTransition: "autoscaling:EC2_INSTANCE_LAUNCHING",
    defaultResult: "CONTINUE",
    heartbeatTimeout: 300,
  },
];

app.synth();
