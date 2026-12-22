import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnDBCluster, CfnDBInstance, CfnDBSubnetGroup } from "aws-cdk-lib/aws-docdb";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegDocdbInstanceRevert");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});
const subnetGroup = new CfnDBSubnetGroup(stack, "SubnetGroup", {
  dbSubnetGroupDescription: "cdkrd docdb instance-revert subnet group",
  subnetIds: vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED }).subnetIds,
});
const cluster = new CfnDBCluster(stack, "Cluster", {
  masterUsername: "cdkrduser",
  masterUserPassword: "Cdkrd-Test-Pw-9281",
  dbSubnetGroupName: subnetGroup.ref,
});
cluster.applyRemovalPolicy(RemovalPolicy.DESTROY);

const instance = new CfnDBInstance(stack, "Instance", {
  dbClusterIdentifier: cluster.ref,
  dbInstanceClass: "db.t3.medium",
  preferredMaintenanceWindow: "sun:05:00-sun:06:00",
});
instance.applyRemovalPolicy(RemovalPolicy.DESTROY);

app.synth();
