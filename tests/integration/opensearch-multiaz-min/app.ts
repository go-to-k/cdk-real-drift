import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnDomain } from "aws-cdk-lib/aws-opensearchservice";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714OsMultiAz");

const domain = new CfnDomain(stack, "HuntOsMultiAz", {
  clusterConfig: {
    instanceType: "t3.small.search",
    instanceCount: 2,
    zoneAwarenessEnabled: true,
  },
  ebsOptions: {
    ebsEnabled: true,
    volumeSize: 10,
  },
});
domain.applyRemovalPolicy(RemovalPolicy.DESTROY);
