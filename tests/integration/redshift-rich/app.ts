// RA3 is deliberate: it is always encrypted, so Encrypted=true is an AWS-forced value under probe.
import { App, Stack } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnCluster, CfnClusterSubnetGroup } from "aws-cdk-lib/aws-redshift";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRedshiftRich");

const vpc = new Vpc(stack, "Vpc", {
  natGateways: 0,
  maxAzs: 2,
  subnetConfiguration: [{ name: "priv", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const sg = new SecurityGroup(stack, "Sg", { vpc });

const subnetGroup = new CfnClusterSubnetGroup(stack, "SubnetGroup", {
  description: "cdkrd integ redshift subnet group",
  subnetIds: vpc.isolatedSubnets.map((s) => s.subnetId),
});

const cluster = new CfnCluster(stack, "Cluster", {
  clusterType: "single-node",
  nodeType: "ra3.large",
  dbName: "probe",
  masterUsername: "admin",
  masterUserPassword: "Cdkrd-Probe-123",
  clusterSubnetGroupName: subnetGroup.ref,
  vpcSecurityGroupIds: [sg.securityGroupId],
  publiclyAccessible: false,
});
cluster.addDependency(subnetGroup);

app.synth();
