import { App, Stack, Tags } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnDBInstance, CfnDBParameterGroup, CfnDBSubnetGroup } from "aws-cdk-lib/aws-rds";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegRdsReplicaHunt");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "db", subnetType: SubnetType.PRIVATE_ISOLATED }],
});

const pg = new CfnDBParameterGroup(stack, "MixedPg", {
  dbParameterGroupName: "CdkrdHunt-Mixed-DPG",
  // Use the current default mysql major: RDS rejects an instance whose default EngineVersion
  // mismatches its parameter group family.
  family: "mysql8.4",
  description: "cdkrd hunt mixed-case parameter group",
});

const sng = new CfnDBSubnetGroup(stack, "MixedSng", {
  dbSubnetGroupName: "CdkrdHunt-Mixed-SNG",
  dbSubnetGroupDescription: "cdkrd hunt mixed-case subnet group",
  subnetIds: vpc.isolatedSubnets.map((s) => s.subnetId),
});

// Mixed-case literals on purpose: a Ref resolves to the lowercased stored name and hides the false
// positive.
const source = new CfnDBInstance(stack, "Source", {
  engine: "mysql",
  dbInstanceClass: "db.t4g.micro",
  allocatedStorage: "20",
  masterUsername: "huntadmin",
  // Not manageMasterUserPassword: RDS rejects a mysql read replica of a source with managed
  // passwords.
  masterUserPassword: "cdkrdHuntPassw0rd1",
  dbParameterGroupName: "CdkrdHunt-Mixed-DPG",
  dbSubnetGroupName: "CdkrdHunt-Mixed-SNG",
  publiclyAccessible: false,
  deletionProtection: false,
});
source.addDependency(pg);
source.addDependency(sng);

new CfnDBInstance(stack, "Replica", {
  sourceDbInstanceIdentifier: source.ref,
  dbInstanceClass: "db.t4g.micro",
  publiclyAccessible: false,
  deletionProtection: false,
});

app.synth();
