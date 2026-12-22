import { App, Stack } from "aws-cdk-lib";
import { AutoScalingGroup, CfnScheduledAction } from "aws-cdk-lib/aws-autoscaling";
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
const stack = new Stack(app, "CdkRealDriftIntegAutoScalingScheduledActionRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const launchTemplate = new LaunchTemplate(stack, "Lt", {
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: MachineImage.latestAmazonLinux2023(),
});

const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  launchTemplate,
  minCapacity: 0,
  maxCapacity: 2,
});

new CfnScheduledAction(stack, "Schedule", {
  autoScalingGroupName: asg.autoScalingGroupName,
  scheduledActionName: "cdkrd-scale-up",
  recurrence: "0 9 * * MON-FRI",
  minSize: 1,
  maxSize: 2,
  desiredCapacity: 1,
  timeZone: "UTC",
});

app.synth();
