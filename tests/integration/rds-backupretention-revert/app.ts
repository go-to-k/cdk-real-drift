import { App, Stack } from "aws-cdk-lib";
import { CfnDBInstance } from "aws-cdk-lib/aws-rds";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRdsBackupRetentionRevert");

new CfnDBInstance(stack, "Db", {
  engine: "mysql",
  engineVersion: "8.0",
  dbInstanceClass: "db.t3.micro",
  allocatedStorage: "20",
  masterUsername: "cdkrdadmin",
  manageMasterUserPassword: true,
  backupRetentionPeriod: 7,
  deletionProtection: false,
  publiclyAccessible: false,
});

app.synth();
