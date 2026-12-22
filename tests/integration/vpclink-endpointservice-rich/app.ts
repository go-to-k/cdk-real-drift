import { App, Stack } from "aws-cdk-lib";
import { VpcLink } from "aws-cdk-lib/aws-apigatewayv2";
import { CfnVPCEndpointService, SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { NetworkLoadBalancer } from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegVpcLinkEndpointSvc");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const nlb = new NetworkLoadBalancer(stack, "Nlb", {
  vpc,
  internetFacing: false,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
});

new CfnVPCEndpointService(stack, "EndpointService", {
  networkLoadBalancerArns: [nlb.loadBalancerArn],
  acceptanceRequired: true,
  supportedIpAddressTypes: ["ipv4"],
});

// SGs are declared z-before-a on purpose so live-side sorting shows up.
const sgZ = new SecurityGroup(stack, "SgZ", { vpc, description: "cdkrd hunt vpclink z" });
const sgA = new SecurityGroup(stack, "SgA", { vpc, description: "cdkrd hunt vpclink a" });

new VpcLink(stack, "Link", {
  vpc,
  vpcLinkName: "cdkrd-hunt-vpclink",
  subnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  securityGroups: [sgZ, sgA],
});

app.synth();
