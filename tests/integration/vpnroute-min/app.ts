import { App, Stack, Tags } from "aws-cdk-lib";
import {
  CfnCustomerGateway,
  CfnVPNConnection,
  CfnVPNConnectionRoute,
  CfnVPNGateway,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714VpnRoute");

const cgw = new CfnCustomerGateway(stack, "HuntCgw", {
  type: "ipsec.1",
  ipAddress: "198.51.100.7",
  bgpAsn: 65000,
});

const vgw = new CfnVPNGateway(stack, "HuntVgw", {
  type: "ipsec.1",
});

const vpn = new CfnVPNConnection(stack, "HuntVpn", {
  type: "ipsec.1",
  customerGatewayId: cgw.ref,
  vpnGatewayId: vgw.ref,
  staticRoutesOnly: true,
});

new CfnVPNConnectionRoute(stack, "HuntVpnRoute", {
  destinationCidrBlock: "203.0.113.0/24",
  vpnConnectionId: vpn.ref,
});
