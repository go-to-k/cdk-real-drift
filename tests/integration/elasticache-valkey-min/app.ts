import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnReplicationGroup } from "aws-cdk-lib/aws-elasticache";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegElastiCacheValkeyMin");

new CfnReplicationGroup(stack, "HuntValkeyRg", {
  replicationGroupDescription: "cdkrd hunt minimal valkey replication group",
  engine: "valkey",
  cacheNodeType: "cache.t4g.micro",
  numCacheClusters: 1,
  // Valkey defaults AutomaticFailover to true (rejects one node) and requires
  // TransitEncryptionEnabled.
  automaticFailoverEnabled: false,
  transitEncryptionEnabled: false,
});
