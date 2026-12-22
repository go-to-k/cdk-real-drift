import { App, Stack } from "aws-cdk-lib";
import {
  AutoScalingGroup,
  PoolState,
} from "aws-cdk-lib/aws-autoscaling";
import {
  InstanceClass,
  InstanceSize,
  InstanceType,
  LaunchTemplate,
  SubnetType,
  UserData,
  Vpc,
} from "aws-cdk-lib/aws-ec2";
import { AsgCapacityProvider, Cluster, EcsOptimizedImage } from "aws-cdk-lib/aws-ecs";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsCapacityProvider");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "p", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const cluster = new Cluster(stack, "Cluster", {
  vpc,
  enableFargateCapacityProviders: true,
});

const lt = new LaunchTemplate(stack, "Lt", {
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: EcsOptimizedImage.amazonLinux2023(),
  userData: UserData.forLinux(),
  requireImdsv2: true,
  // addAsgCapacityProvider adds ECS config to userdata, so the launch template must define a role.
  role: new Role(stack, "InstanceRole", {
    assumedBy: new ServicePrincipal("ec2.amazonaws.com"),
  }),
});

const asg = new AutoScalingGroup(stack, "Asg", {
  vpc,
  launchTemplate: lt,
  minCapacity: 0,
  maxCapacity: 1,
  vpcSubnets: { subnetType: SubnetType.PUBLIC },
});

asg.addWarmPool({
  minGroupSize: 0,
  maxGroupPreparedCapacity: 0,
  poolState: PoolState.STOPPED,
  reuseOnScaleIn: false,
});

const cp = new AsgCapacityProvider(stack, "Cp", {
  capacityProviderName: "cdkrd-hunt-cp",
  autoScalingGroup: asg,
  enableManagedScaling: true,
  // Termination protection must stay OFF so teardown never blocks on protected instances.
  enableManagedTerminationProtection: false,
  targetCapacityPercent: 80,
  minimumScalingStepSize: 1,
  maximumScalingStepSize: 5,
  instanceWarmupPeriod: 120,
});
cluster.addAsgCapacityProvider(cp);

app.synth();
