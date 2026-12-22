import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnTransitGateway } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegTransitGatewayRich");

const tgw = new CfnTransitGateway(stack, "Tgw", {
  amazonSideAsn: 64512,
  description: "cdk-real-drift integ transit gateway",
  autoAcceptSharedAttachments: "disable",
  defaultRouteTableAssociation: "enable",
  defaultRouteTablePropagation: "enable",
  dnsSupport: "enable",
  vpnEcmpSupport: "enable",
  multicastSupport: "disable",
});

Tags.of(tgw).add("team", "network");

app.synth();
