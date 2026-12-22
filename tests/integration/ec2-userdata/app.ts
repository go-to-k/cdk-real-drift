import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  AmazonLinuxCpuType,
  Instance,
  InstanceClass,
  InstanceSize,
  InstanceType,
  MachineImage,
  SubnetType,
  UserData,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEc2UserData");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [
    { name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 },
  ],
});

const userData = UserData.forLinux();
userData.addCommands(
  "set -euo pipefail",
  "echo cdkrd-ec2-userdata-test > /tmp/marker",
  "yum install -y jq || true",
);

const instance = new Instance(stack, "Host", {
  vpc,
  vpcSubnets: { subnetType: SubnetType.PUBLIC },
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  machineImage: MachineImage.latestAmazonLinux2023({
    cpuType: AmazonLinuxCpuType.X86_64,
    cachedInContext: false,
  }),
  userData,
});
instance.applyRemovalPolicy(RemovalPolicy.DESTROY);

app.synth();
