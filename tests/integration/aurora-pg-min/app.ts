import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDBCluster } from "aws-cdk-lib/aws-rds";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegAuroraPgMin");

new CfnDBCluster(stack, "HuntAuroraPg", {
  engine: "aurora-postgresql",
  masterUsername: "huntadmin",
  masterUserPassword: "cdkrdHuntPassw0rd1",
});
