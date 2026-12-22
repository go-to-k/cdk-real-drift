import { App, RemovalPolicy, Size, Stack } from "aws-cdk-lib";
import { EbsDeviceVolumeType, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  Cluster,
  ContainerImage,
  FargateService,
  FargateTaskDefinition,
  ServiceManagedVolume,
} from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkrdIntegEcsWriteonly");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const cluster = new Cluster(stack, "Cluster", { vpc });

const taskDefinition = new FargateTaskDefinition(stack, "TaskDef", {
  memoryLimitMiB: 512,
  cpu: 256,
});

const container = taskDefinition.addContainer("App", {
  image: ContainerImage.fromRegistry("public.ecr.aws/amazonlinux/amazonlinux:latest"),
  memoryLimitMiB: 512,
  command: ["echo", "hello"],
  // Keep env vars non-sorted: Cloud Control returns Environment shuffled, and check must stay
  // CLEAN.
  environment: { ZEBRA: "1", ALPHA: "2", MIKE: "3", BRAVO: "4" },
});

// Managed EBS volume: adds a configuredAtLaunch volume to the task definition and write-only
// VolumeConfigurations to the service.
const ebsVolume = new ServiceManagedVolume(stack, "EbsVolume", {
  name: "ebs-data",
  managedEBSVolume: {
    size: Size.gibibytes(1),
    volumeType: EbsDeviceVolumeType.GP3,
  },
});
ebsVolume.mountIn(container, { containerPath: "/ebs-data", readOnly: false });
taskDefinition.addVolume(ebsVolume);

const service = new FargateService(stack, "Service", {
  cluster,
  taskDefinition,
  desiredCount: 0,
  assignPublicIp: true,
  vpcSubnets: { subnetType: SubnetType.PUBLIC },
});
service.addVolume(ebsVolume);

service.applyRemovalPolicy(RemovalPolicy.DESTROY);

app.synth();
