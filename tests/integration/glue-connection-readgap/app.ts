// Keep the NETWORK type: it carries no credentials, so no secret reaches the baseline.
import { App, Stack } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnConnection } from "aws-cdk-lib/aws-glue";

const app = new App();
// Env-bound for concrete AZs: NETWORK connections need one, and Fn::GetAZs stays unresolved.
const stack = new Stack(app, "CdkRealDriftIntegGlueConnectionReadgap", {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION ?? "us-east-1",
  },
});

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [
    { name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});
const sg = new SecurityGroup(stack, "Sg", { vpc });
const subnet = vpc.isolatedSubnets[0]!;

new CfnConnection(stack, "Conn", {
  catalogId: stack.account,
  connectionInput: {
    name: "cdkrd-network-conn",
    connectionType: "NETWORK",
    description: "cdkrd glue connection read-gap probe",
    physicalConnectionRequirements: {
      subnetId: subnet.subnetId,
      securityGroupIdList: [sg.securityGroupId],
      availabilityZone: subnet.availabilityZone,
    },
  },
});

app.synth();
