import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDBInstance } from "aws-cdk-lib/aws-rds";
import { CfnRole } from "aws-cdk-lib/aws-iam";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntRdsRevertTwins0713");

const monRole = new CfnRole(stack, "MonRole", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Principal: { Service: "monitoring.rds.amazonaws.com" }, Action: "sts:AssumeRole" },
    ],
  },
  managedPolicyArns: ["arn:aws:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"],
});

// Only required props on purpose: the properties mutated out of band must stay undeclared.
new CfnDBInstance(stack, "Db", {
  engine: "mariadb",
  dbInstanceClass: "db.t3.micro",
  allocatedStorage: "20",
  masterUsername: "cdkrdadmin",
  masterUserPassword: "CdkrdHunt0713Pass",
  publiclyAccessible: false,
  deletionProtection: false,
});

// verify-detect.sh needs the monitoring role; it resolves the ARN from the stack resources.
void monRole;

app.synth();
