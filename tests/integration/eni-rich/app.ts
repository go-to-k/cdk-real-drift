import { App, Stack } from "aws-cdk-lib";
import { CfnNetworkInterface, SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEniRich");

const vpc = new Vpc(stack, "Vpc", {
  natGateways: 0,
  maxAzs: 1,
  subnetConfiguration: [{ name: "pub", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const sg1 = new SecurityGroup(stack, "Sg1", { vpc, allowAllOutbound: true });
const sg2 = new SecurityGroup(stack, "Sg2", { vpc, allowAllOutbound: true });

new CfnNetworkInterface(stack, "Eni", {
  subnetId: vpc.publicSubnets[0]!.subnetId,
  description: "cdkrd integ network interface",
  groupSet: [sg1.securityGroupId, sg2.securityGroupId],
  sourceDestCheck: true,
  tags: [{ key: "purpose", value: "cdkrd-integ" }],
});

app.synth();
