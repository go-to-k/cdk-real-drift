import { App, Stack } from "aws-cdk-lib";
import {
  AutoScalingGroup,
  CfnAutoScalingGroup,
} from "aws-cdk-lib/aws-autoscaling";
import {
  AmazonLinuxImage,
  InstanceClass,
  InstanceSize,
  InstanceType,
  LaunchTemplate,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAsgAzReorder");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 3,
  natGateways: 0,
  subnetConfiguration: [{ name: "pub", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  vpcSubnets: { subnetType: SubnetType.PUBLIC },
  // LaunchTemplate because LaunchConfiguration is unavailable in new accounts.
  launchTemplate: new LaunchTemplate(stack, "Lt", {
    instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
    machineImage: new AmazonLinuxImage(),
  }),
  minCapacity: 0,
  maxCapacity: 1,
  desiredCapacity: 0,
});

// No AvailabilityZones override: it cannot match the env-agnostic Fn::GetAZs subnets.
void (asg.node.defaultChild as CfnAutoScalingGroup);

app.synth();
