import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { BackupPlan, BackupPlanRule, BackupVault } from "aws-cdk-lib/aws-backup";
import { Schedule } from "aws-cdk-lib/aws-events";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegBackupRich");

const vault = new BackupVault(stack, "Vault", {
  backupVaultName: "cdkrd-backup-rich",
  removalPolicy: RemovalPolicy.DESTROY,
});

const plan = new BackupPlan(stack, "Plan", {
  backupPlanName: "cdkrd-backup-rich",
  backupVault: vault,
});
plan.addRule(
  new BackupPlanRule({
    ruleName: "Daily",
    scheduleExpression: Schedule.cron({ hour: "5", minute: "0" }),
    startWindow: Duration.hours(1),
    completionWindow: Duration.hours(2),
    moveToColdStorageAfter: Duration.days(30),
    deleteAfter: Duration.days(120),
  })
);

app.synth();
