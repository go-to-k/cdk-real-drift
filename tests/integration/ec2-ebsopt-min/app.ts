// m5.large is deliberate: EBS-optimized by default, so live EbsOptimized is true though
// undeclared.
import { App, Stack, Tags } from "aws-cdk-lib";
import {
  AmazonLinuxCpuType,
  CfnInstance,
  MachineImage,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegEc2EbsOptMin");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

new CfnInstance(stack, "HuntM5", {
  imageId: MachineImage.latestAmazonLinux2023({
    cpuType: AmazonLinuxCpuType.X86_64,
  }).getImage(stack).imageId,
  instanceType: "m5.large",
  subnetId: vpc.selectSubnets({ subnetType: SubnetType.PUBLIC }).subnetIds[0],
});
