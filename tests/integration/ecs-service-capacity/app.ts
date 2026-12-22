import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  Cluster,
  ContainerImage,
  FargateService,
  FargateTaskDefinition,
} from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsServiceCapacity");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "p", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});
const cluster = new Cluster(stack, "Cluster", {
  vpc,
  enableFargateCapacityProviders: true,
});
const taskDef = new FargateTaskDefinition(stack, "Task", { cpu: 256, memoryLimitMiB: 512 });
taskDef.addContainer("c", {
  image: ContainerImage.fromRegistry("public.ecr.aws/amazonlinux/amazonlinux:latest"),
  command: ["sleep", "3600"],
});

new FargateService(stack, "Svc", {
  cluster,
  taskDefinition: taskDef,
  desiredCount: 0,
  assignPublicIp: true,
  vpcSubnets: { subnetType: SubnetType.PUBLIC },
  // Keep SPOT before ON-DEMAND: set-reorder probe.
  capacityProviderStrategies: [
    { capacityProvider: "FARGATE_SPOT", weight: 2 },
    { capacityProvider: "FARGATE", weight: 1, base: 1 },
  ],
});

app.synth();
