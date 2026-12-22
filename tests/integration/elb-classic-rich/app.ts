import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  LoadBalancer,
  LoadBalancingProtocol,
} from "aws-cdk-lib/aws-elasticloadbalancing";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbClassicRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const lb = new LoadBalancer(stack, "Clb", {
  vpc,
  internetFacing: false,
  subnetSelection: { subnetType: SubnetType.PRIVATE_ISOLATED },
  healthCheck: {
    port: 80,
    path: "/",
    protocol: LoadBalancingProtocol.HTTP,
    interval: undefined,
    timeout: undefined,
    healthyThreshold: undefined,
    unhealthyThreshold: undefined,
  },
});

lb.addListener({
  externalPort: 80,
  externalProtocol: LoadBalancingProtocol.HTTP,
  internalPort: 80,
  internalProtocol: LoadBalancingProtocol.HTTP,
});

app.synth();
