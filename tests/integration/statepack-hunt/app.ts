import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnDBInstance } from "aws-cdk-lib/aws-rds";
import { CfnCacheCluster, CfnSubnetGroup } from "aws-cdk-lib/aws-elasticache";
import { CfnKeyspace, CfnTable } from "aws-cdk-lib/aws-cassandra";
import { CfnSecurityGroup, CfnSubnet, CfnVPC } from "aws-cdk-lib/aws-ec2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const s = new Stack(app, "CdkrdHunt0801State");

// No StorageType (400 GiB probes the gp3 default); BackupRetentionPeriod stays default so a
// replica is legal.
const src = new CfnDBInstance(s, "SrcDb", {
  engine: "postgres",
  dbInstanceClass: "db.t4g.micro",
  allocatedStorage: "400",
  masterUsername: "cdkrdhunt",
  masterUserPassword: "Cdkrd-hunt0801-pg!",
});
src.applyRemovalPolicy(RemovalPolicy.DESTROY);

const replica = new CfnDBInstance(s, "ReplicaDb", {
  sourceDbInstanceIdentifier: src.ref,
  dbInstanceClass: "db.t4g.micro",
});
replica.applyRemovalPolicy(RemovalPolicy.DESTROY);

const vpc = new CfnVPC(s, "Vpc", { cidrBlock: "10.66.0.0/16" });
const sn1 = new CfnSubnet(s, "Sn1", {
  vpcId: vpc.ref,
  cidrBlock: "10.66.0.0/24",
  availabilityZone: "us-east-1a",
});
const sn2 = new CfnSubnet(s, "Sn2", {
  vpcId: vpc.ref,
  cidrBlock: "10.66.1.0/24",
  availabilityZone: "us-east-1b",
});
const cacheSubnets = new CfnSubnetGroup(s, "CacheSubnets", {
  description: "cdkrd hunt0801 memcached subnets",
  subnetIds: [sn1.ref, sn2.ref],
});
// A memcached cluster in a subnet group requires VpcSecurityGroupIds (redis does not).
const mcSg = new CfnSecurityGroup(s, "McSg", {
  groupDescription: "cdkrd hunt0801 memcached sg",
  vpcId: vpc.ref,
});
const mc = new CfnCacheCluster(s, "Memcached0801", {
  engine: "memcached",
  cacheNodeType: "cache.t3.micro",
  numCacheNodes: 2,
  cacheSubnetGroupName: cacheSubnets.ref,
  vpcSecurityGroupIds: [mcSg.attrGroupId],
});
mc.applyRemovalPolicy(RemovalPolicy.DESTROY);

const ks = new CfnKeyspace(s, "Ks0801", { keyspaceName: "cdkrd_hunt0801" });
const barestTable = new CfnTable(s, "BarestTable", {
  keyspaceName: "cdkrd_hunt0801",
  tableName: "barest0801",
  partitionKeyColumns: [{ columnName: "pk", columnType: "text" }],
});
barestTable.addDependency(ks);
const provTable = new CfnTable(s, "ProvTable", {
  keyspaceName: "cdkrd_hunt0801",
  tableName: "prov0801",
  partitionKeyColumns: [{ columnName: "pk", columnType: "text" }],
  billingMode: {
    mode: "PROVISIONED",
    provisionedThroughput: { readCapacityUnits: 1, writeCapacityUnits: 1 },
  },
});
provTable.addDependency(ks);

app.synth();
