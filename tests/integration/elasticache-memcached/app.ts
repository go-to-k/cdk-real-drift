import { App, Stack } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnCacheCluster, CfnSubnetGroup } from "aws-cdk-lib/aws-elasticache";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElasticacheMemcached");

const vpc = new Vpc(stack, "Vpc", {
  natGateways: 0,
  maxAzs: 2,
  subnetConfiguration: [{ name: "priv", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const sg = new SecurityGroup(stack, "Sg", { vpc });

const subnetGroup = new CfnSubnetGroup(stack, "SubnetGroup", {
  description: "cdkrd integ memcached subnet group",
  subnetIds: vpc.isolatedSubnets.map((s) => s.subnetId),
});

const cluster = new CfnCacheCluster(stack, "Cache", {
  engine: "memcached",
  cacheNodeType: "cache.t3.micro",
  numCacheNodes: 1,
  engineVersion: "1.6.22",
  azMode: "single-az",
  cacheSubnetGroupName: subnetGroup.ref,
  vpcSecurityGroupIds: [sg.securityGroupId],
  port: 11211,
});
cluster.addDependency(subnetGroup);

app.synth();
