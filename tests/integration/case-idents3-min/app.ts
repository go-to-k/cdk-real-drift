// Mixed case is a deliberate echo probe; CFn rejects it for MemoryDB SubnetGroup/User/ACL names.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnCluster } from "aws-cdk-lib/aws-redshift";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714CaseIdents3");

new CfnCluster(stack, "HuntRsCluster", {
  clusterIdentifier: "CdkrdHunt-Mixed-RsCluster",
  clusterType: "single-node",
  nodeType: "ra3.large",
  dbName: "huntdb",
  masterUsername: "huntadmin",
  masterUserPassword: "CdkrdHuntPassw0rd1",
});
