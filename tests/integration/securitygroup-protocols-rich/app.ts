import { App, Stack, Tags } from "aws-cdk-lib";
import { Peer, Port, PrefixList, SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSgProto");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const pl = new PrefixList(stack, "Pl", {
  maxEntries: 4,
  entries: [{ cidr: "10.5.0.0/16", description: "corp" }],
});

// allowAllOutbound:false plus explicit egress rules avoids CDK's dummy deny-all rule.
const sg = new SecurityGroup(stack, "Sg", { vpc, allowAllOutbound: false });

sg.addIngressRule(Peer.ipv4("10.0.0.0/24"), Port.tcp(443), "https");
sg.addIngressRule(Peer.ipv4("10.0.1.0/24"), Port.tcpRange(8000, 8100), "app range");
sg.addIngressRule(Peer.ipv4("10.0.2.0/24"), Port.udpRange(5000, 5010), "udp range");
sg.addIngressRule(Peer.ipv4("10.0.3.0/24"), Port.icmpPing(), "icmp ping");
sg.addIngressRule(Peer.ipv4("10.0.4.0/24"), Port.allIcmp(), "icmp all");
sg.addIngressRule(Peer.ipv6("2001:db8::/32"), Port.tcp(22), "ssh ipv6");
sg.addIngressRule(Peer.prefixList(pl.prefixListId), Port.tcp(3306), "mysql from prefix list");
sg.addIngressRule(sg, Port.tcp(9000), "self ref");

// An IPv6 all-traffic egress needs allowAllIpv6Outbound; addEgressRule cannot express it.
sg.addEgressRule(Peer.ipv6("::/0"), Port.tcp(443), "https out ipv6");
sg.addEgressRule(Peer.ipv4("0.0.0.0/0"), Port.tcp(443), "https out");

Tags.of(sg).add("team", "platform");

app.synth();
