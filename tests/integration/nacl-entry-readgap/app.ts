import { App, Stack } from "aws-cdk-lib";
import {
  AclCidr,
  AclTraffic,
  Action,
  NetworkAcl,
  SubnetType,
  TrafficDirection,
  Vpc,
} from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegNaclEntry");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const nacl = new NetworkAcl(stack, "Nacl", {
  vpc,
  subnetSelection: { subnetType: SubnetType.PRIVATE_ISOLATED },
});

nacl.addEntry("InHttps", {
  cidr: AclCidr.anyIpv4(),
  traffic: AclTraffic.tcpPort(443),
  direction: TrafficDirection.INGRESS,
  ruleNumber: 100,
  ruleAction: Action.ALLOW,
});
nacl.addEntry("InEphemeral", {
  cidr: AclCidr.anyIpv4(),
  traffic: AclTraffic.tcpPortRange(1024, 65535),
  direction: TrafficDirection.INGRESS,
  ruleNumber: 110,
  ruleAction: Action.ALLOW,
});
nacl.addEntry("InIcmp", {
  cidr: AclCidr.anyIpv4(),
  traffic: AclTraffic.icmp({ type: 8, code: -1 }),
  direction: TrafficDirection.INGRESS,
  ruleNumber: 120,
  ruleAction: Action.ALLOW,
});
nacl.addEntry("InDenySmtp", {
  cidr: AclCidr.ipv4("10.0.0.0/8"),
  traffic: AclTraffic.tcpPort(25),
  direction: TrafficDirection.INGRESS,
  ruleNumber: 130,
  ruleAction: Action.DENY,
});
nacl.addEntry("OutAll", {
  cidr: AclCidr.anyIpv4(),
  traffic: AclTraffic.allTraffic(),
  direction: TrafficDirection.EGRESS,
  ruleNumber: 100,
  ruleAction: Action.ALLOW,
});

app.synth();
