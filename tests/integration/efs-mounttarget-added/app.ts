import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnFileSystem, CfnMountTarget } from "aws-cdk-lib/aws-efs";

const app = new App();
const stack = new Stack(app, "CdkrdIntegEfsMountTargetAdded");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "p", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const sg = new SecurityGroup(stack, "Sg", { vpc });

const fs = new CfnFileSystem(stack, "Fs");
fs.applyRemovalPolicy(RemovalPolicy.DESTROY);

// Keep in subnet[0]: EFS allows one mount target per AZ, and verify.sh adds another in subnet[1].
new CfnMountTarget(stack, "DeclaredMt", {
  fileSystemId: fs.ref,
  subnetId: vpc.publicSubnets[0].subnetId,
  securityGroups: [sg.securityGroupId],
});

app.synth();
