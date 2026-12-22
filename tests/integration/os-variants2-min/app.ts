import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnDomain } from "aws-cdk-lib/aws-opensearchservice";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714OsVariants2");

const dedMaster = new CfnDomain(stack, "HuntOsDedMaster", {
  clusterConfig: {
    instanceType: "t3.small.search",
    instanceCount: 2,
    zoneAwarenessEnabled: true,
    dedicatedMasterEnabled: true,
    dedicatedMasterType: "t3.small.search",
  },
  ebsOptions: {
    ebsEnabled: true,
    volumeSize: 10,
  },
});
dedMaster.applyRemovalPolicy(RemovalPolicy.DESTROY);

const esLegacy = new CfnDomain(stack, "HuntEsLegacy", {
  engineVersion: "Elasticsearch_7.10",
  clusterConfig: {
    instanceType: "t3.small.search",
    instanceCount: 1,
  },
  ebsOptions: {
    ebsEnabled: true,
    volumeSize: 10,
  },
});
esLegacy.applyRemovalPolicy(RemovalPolicy.DESTROY);
