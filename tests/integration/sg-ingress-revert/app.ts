import { App, Stack } from "aws-cdk-lib";
import { CfnSecurityGroup } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSgIngressRevert");

new CfnSecurityGroup(stack, "Sg", {
  groupDescription: "cdkrd sg ingress revert probe",
  securityGroupIngress: [
    {
      ipProtocol: "tcp",
      fromPort: 22,
      toPort: 22,
      cidrIp: "10.0.0.0/16",
      description: "ssh from vpc",
    },
  ],
});

app.synth();
