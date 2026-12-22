import { App, Stack } from "aws-cdk-lib";
import { Vpc, SubnetType } from "aws-cdk-lib/aws-ec2";
import {
  CfnDBSubnetGroup,
  CfnDBCluster,
  CfnDBInstance,
} from "aws-cdk-lib/aws-neptune";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegNeptuneRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [
    {
      name: "Isolated",
      subnetType: SubnetType.PRIVATE_ISOLATED,
      cidrMask: 24,
    },
  ],
});

const subnetGroup = new CfnDBSubnetGroup(stack, "SubnetGroup", {
  dbSubnetGroupDescription: "Neptune subnet group across isolated subnets",
  subnetIds: vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED })
    .subnetIds,
});

const cluster = new CfnDBCluster(stack, "Cluster", {
  // Partial major.minor on purpose: Neptune expands it to a concrete patch version, which is the
  // false positive under test.
  engineVersion: "1.3",
  dbSubnetGroupName: subnetGroup.ref,
  deletionProtection: false,
});
cluster.addDependency(subnetGroup);

new CfnDBInstance(stack, "Instance", {
  // db.t4g.medium is a small class Neptune 1.3.x supports in ap-northeast-1.
  dbInstanceClass: "db.t4g.medium",
  dbClusterIdentifier: cluster.ref,
});

app.synth();
