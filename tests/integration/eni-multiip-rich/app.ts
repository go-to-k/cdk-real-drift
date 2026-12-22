import { App, Stack } from "aws-cdk-lib";
import { CfnNetworkInterface, IpAddresses, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEniMultiipRich");

const vpc = new Vpc(stack, "Vpc", {
  ipAddresses: IpAddresses.cidr("10.0.0.0/16"),
  natGateways: 0,
  maxAzs: 1,
  subnetConfiguration: [{ name: "pub", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

// Keep secondary IPs non-sorted (reorder probe); AWS reserves .1-.3 and .255 in the subnet.
new CfnNetworkInterface(stack, "Eni", {
  subnetId: vpc.publicSubnets[0]!.subnetId,
  description: "cdkrd integ multi-ip network interface",
  privateIpAddresses: [
    { privateIpAddress: "10.0.0.10", primary: true },
    { privateIpAddress: "10.0.0.200", primary: false },
    { privateIpAddress: "10.0.0.50", primary: false },
    { privateIpAddress: "10.0.0.150", primary: false },
  ],
});

app.synth();
