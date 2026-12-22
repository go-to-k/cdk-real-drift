import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { InstanceClass, InstanceSize, InstanceType, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { DatabaseCluster } from "aws-cdk-lib/aws-docdb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDocdbRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

new DatabaseCluster(stack, "Cluster", {
  masterUser: { username: "cdkrduser" },
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM),
  instances: 1,
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  backup: { retention: Duration.days(3) },
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
