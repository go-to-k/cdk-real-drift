import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnReplicationGroup } from "aws-cdk-lib/aws-elasticache";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegElastiCacheCmeMin");

new CfnReplicationGroup(stack, "HuntCmeRg", {
  replicationGroupDescription: "cdkrd hunt minimal cluster-mode-enabled rg",
  engine: "redis",
  cacheNodeType: "cache.t4g.micro",
  numNodeGroups: 2,
  replicasPerNodeGroup: 0,
});
