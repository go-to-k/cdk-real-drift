import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  LoadBalancer,
  LoadBalancingProtocol,
} from "aws-cdk-lib/aws-elasticloadbalancing";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbClassicHttps");

const certArn = stack.node.tryGetContext("certArn");
if (!certArn) throw new Error("pass -c certArn=<iam-server-cert-arn>");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "pub", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const lb = new LoadBalancer(stack, "Clb", {
  vpc,
  internetFacing: true,
  healthCheck: { port: 80 },
});

lb.addListener({
  externalPort: 443,
  externalProtocol: LoadBalancingProtocol.HTTPS,
  internalPort: 80,
  internalProtocol: LoadBalancingProtocol.HTTP,
  sslCertificateArn: certArn,
});

app.synth();
