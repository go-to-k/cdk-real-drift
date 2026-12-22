import { App, Stack } from "aws-cdk-lib";
import { Peer, Port, SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { Effect, PolicyDocument, PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnIPSet } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegMutationArrays");

new Role(stack, "Role", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
  inlinePolicies: {
    P: new PolicyDocument({
      statements: [
        new PolicyStatement({ effect: Effect.ALLOW, actions: ["s3:GetObject"], resources: ["*"] }),
      ],
    }),
  },
});

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 1,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});
const sg = new SecurityGroup(stack, "Sg", { vpc, allowAllOutbound: true });
sg.addIngressRule(Peer.ipv4("10.0.0.0/24"), Port.tcp(443), "https a");
sg.addIngressRule(Peer.ipv4("10.0.1.0/24"), Port.tcp(443), "https b");

new CfnIPSet(stack, "IpSet", {
  name: "cdkrd-integ-mut-ipset",
  scope: "REGIONAL",
  ipAddressVersion: "IPV4",
  addresses: ["192.0.2.0/24", "198.51.100.0/24"],
});

app.synth();
