import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  Cluster,
  ContainerImage,
  FargateService,
  FargateTaskDefinition,
} from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsRevision");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const cluster = new Cluster(stack, "Cluster", { vpc, clusterName: "cdkrd-ecs-revision" });

const taskDef = new FargateTaskDefinition(stack, "Task", { cpu: 256, memoryLimitMiB: 512 });
taskDef.addContainer("app", {
  image: ContainerImage.fromRegistry("public.ecr.aws/amazonlinux/amazonlinux:2"),
});

new FargateService(stack, "Service", {
  cluster,
  taskDefinition: taskDef,
  desiredCount: 0,
  serviceName: "cdkrd-ecs-revision-svc",
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
});

app.synth();
