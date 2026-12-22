import { App, Size, Stack } from "aws-cdk-lib";
import {
  EcsFargateContainerDefinition,
  EcsJobDefinition,
  FargateComputeEnvironment,
  JobQueue,
} from "aws-cdk-lib/aws-batch";
import { ContainerImage } from "aws-cdk-lib/aws-ecs";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegBatchRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [
    { name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});

const computeEnv = new FargateComputeEnvironment(stack, "FargateCE", {
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  maxvCpus: 16,
  spot: false,
});

const queue = new JobQueue(stack, "Queue", {
  priority: 1,
});
queue.addComputeEnvironment(computeEnv, 1);

new EcsJobDefinition(stack, "JobDef", {
  retryAttempts: 2,
  container: new EcsFargateContainerDefinition(stack, "Container", {
    image: ContainerImage.fromRegistry("public.ecr.aws/amazonlinux/amazonlinux:latest"),
    cpu: 0.25,
    memory: Size.mebibytes(512),
  }),
});

app.synth();
