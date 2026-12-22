import { App, Stack } from "aws-cdk-lib";
import {
  CfnTransitGateway,
  CfnTransitGatewayRoute,
  CfnTransitGatewayRouteTable,
  CfnTransitGatewayRouteTableAssociation,
  CfnTransitGatewayRouteTablePropagation,
  CfnTransitGatewayVpcAttachment,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegTgwRouteTableReadGap");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const tgw = new CfnTransitGateway(stack, "Tgw", {
  // Disable default association/propagation so the custom route table owns them.
  defaultRouteTableAssociation: "disable",
  defaultRouteTablePropagation: "disable",
});

const attachment = new CfnTransitGatewayVpcAttachment(stack, "Attachment", {
  transitGatewayId: tgw.ref,
  vpcId: vpc.vpcId,
  subnetIds: vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED }).subnetIds,
});

const routeTable = new CfnTransitGatewayRouteTable(stack, "RouteTable", {
  transitGatewayId: tgw.ref,
});

new CfnTransitGatewayRouteTableAssociation(stack, "Association", {
  transitGatewayRouteTableId: routeTable.ref,
  transitGatewayAttachmentId: attachment.ref,
});

new CfnTransitGatewayRouteTablePropagation(stack, "Propagation", {
  transitGatewayRouteTableId: routeTable.ref,
  transitGatewayAttachmentId: attachment.ref,
});

new CfnTransitGatewayRoute(stack, "Route", {
  transitGatewayRouteTableId: routeTable.ref,
  destinationCidrBlock: "10.99.0.0/16",
  transitGatewayAttachmentId: attachment.ref,
});

app.synth();
