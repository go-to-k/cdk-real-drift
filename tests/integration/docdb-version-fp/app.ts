import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnDBCluster, CfnDBSubnetGroup } from "aws-cdk-lib/aws-docdb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDocdbVersionFp");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const subnetGroup = new CfnDBSubnetGroup(stack, "SubnetGroup", {
  dbSubnetGroupDescription: "cdkrd docdb version-fp subnet group",
  subnetIds: vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED }).subnetIds,
});

const cluster = new CfnDBCluster(stack, "Cluster", {
  // Keep the partial version: DocDB reads "5.0" back as "5.0.0", which is what this tests.
  engineVersion: "5.0",
  masterUsername: "cdkrduser",
  masterUserPassword: "Cdkrd-Test-Pw-9281",
  dbSubnetGroupName: subnetGroup.ref,
});
cluster.applyRemovalPolicy(RemovalPolicy.DESTROY);

app.synth();
