import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Vpc, InstanceType, InstanceClass, InstanceSize, MachineImage, SubnetType, LaunchTemplate } from "aws-cdk-lib/aws-ec2";
import { AutoScalingGroup, CfnScalingPolicy } from "aws-cdk-lib/aws-autoscaling";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAsgStepScaling");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

// LaunchConfigurations are blocked for new accounts; use a LaunchTemplate.
const launchTemplate = new LaunchTemplate(stack, "Lt", {
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: MachineImage.latestAmazonLinux2023(),
});

const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  launchTemplate,
  minCapacity: 0,
  maxCapacity: 4,
  desiredCapacity: 0,
});

// L1 because L2 scaleOnMetric sorts steps. Keep StepAdjustments out of bound order (upper band
// first).
new CfnScalingPolicy(stack, "StepPolicy", {
  autoScalingGroupName: asg.autoScalingGroupName,
  policyType: "StepScaling",
  adjustmentType: "ChangeInCapacity",
  metricAggregationType: "Average",
  stepAdjustments: [
    { metricIntervalLowerBound: 50, scalingAdjustment: 3 },
    { metricIntervalLowerBound: 10, metricIntervalUpperBound: 50, scalingAdjustment: 1 },
    { metricIntervalUpperBound: 10, scalingAdjustment: -1 },
  ],
});

app.synth();
