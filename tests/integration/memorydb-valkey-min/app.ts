import { App, Stack, Tags } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnCluster, CfnSubnetGroup } from "aws-cdk-lib/aws-memorydb";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegMemoryDbValkeyMin");

const vpc = new Vpc(stack, "Vpc", {
  natGateways: 0,
  maxAzs: 2,
  subnetConfiguration: [{ name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED }],
});

const subnetGroup = new CfnSubnetGroup(stack, "HuntSubnetGroup", {
  subnetGroupName: "cdkrd-hunt-mdb-valkey-sng",
  subnetIds: vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED }).subnetIds,
});

new CfnCluster(stack, "HuntValkeyCluster", {
  clusterName: "cdkrd-hunt-mdb-valkey",
  nodeType: "db.t4g.small",
  aclName: "open-access",
  engine: "valkey",
  subnetGroupName: subnetGroup.ref,
});
