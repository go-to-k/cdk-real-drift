import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDBInstance } from "aws-cdk-lib/aws-rds";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegRdsSqlServerMin");

new CfnDBInstance(stack, "HuntSqlServer", {
  engine: "sqlserver-ex",
  dbInstanceClass: "db.t3.micro",
  allocatedStorage: "20",
  masterUsername: "huntadmin",
  masterUserPassword: "cdkrdHuntPassw0rd1",
});
