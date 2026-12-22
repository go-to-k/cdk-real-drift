// L1 because the L2 forces a version. LicenseModel is declared: Oracle's API default is
// bring-your-own-license.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDBInstance } from "aws-cdk-lib/aws-rds";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714RdsOracle");

new CfnDBInstance(stack, "HuntOracle", {
  engine: "oracle-se2",
  dbInstanceClass: "db.t3.small",
  allocatedStorage: "20",
  licenseModel: "license-included",
  masterUsername: "huntadmin",
  masterUserPassword: "CdkrdHuntPassw0rd1",
});
