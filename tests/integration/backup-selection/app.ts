import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { BackupPlan, BackupPlanRule, BackupVault } from "aws-cdk-lib/aws-backup";
import { CfnBackupSelection } from "aws-cdk-lib/aws-backup";
import { Schedule } from "aws-cdk-lib/aws-events";
import { Role, ServicePrincipal, ManagedPolicy } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegBackupSelection");

const vault = new BackupVault(stack, "Vault", {
  backupVaultName: "cdkrd-backup-selection",
  removalPolicy: RemovalPolicy.DESTROY,
});
const plan = new BackupPlan(stack, "Plan", {
  backupPlanName: "cdkrd-backup-selection",
  backupVault: vault,
});
plan.addRule(
  new BackupPlanRule({
    ruleName: "Daily",
    scheduleExpression: Schedule.cron({ hour: "5", minute: "0" }),
    startWindow: Duration.hours(1),
    completionWindow: Duration.hours(2),
    deleteAfter: Duration.days(35),
  })
);

const role = new Role(stack, "BackupRole", {
  assumedBy: new ServicePrincipal("backup.amazonaws.com"),
  managedPolicies: [
    ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSBackupServiceRolePolicyForBackup"),
  ],
});

// ListOfTags declared non-sorted by ConditionKey on purpose (reorder probe).
new CfnBackupSelection(stack, "SelByTags", {
  backupPlanId: plan.backupPlanId,
  backupSelection: {
    selectionName: "cdkrd-by-tags",
    iamRoleArn: role.roleArn,
    listOfTags: [
      { conditionType: "STRINGEQUALS", conditionKey: "zeta", conditionValue: "1" },
      { conditionType: "STRINGEQUALS", conditionKey: "alpha", conditionValue: "2" },
      { conditionType: "STRINGEQUALS", conditionKey: "mike", conditionValue: "3" },
    ],
  },
});

// Conditions.StringEquals declared non-sorted by ConditionKey on purpose (reorder probe).
new CfnBackupSelection(stack, "SelByConditions", {
  backupPlanId: plan.backupPlanId,
  backupSelection: {
    selectionName: "cdkrd-by-conditions",
    iamRoleArn: role.roleArn,
    // AWS rejects a selection with only Conditions; it needs non-empty Resources or ListOfTags.
    resources: ["arn:aws:ec2:*:*:instance/*"],
    // L1 `conditions` is free-form and not case-mapped, so write CFn PascalCase keys.
    conditions: {
      StringEquals: [
        { ConditionKey: "aws:ResourceTag/zebra", ConditionValue: "x" },
        { ConditionKey: "aws:ResourceTag/apple", ConditionValue: "y" },
        { ConditionKey: "aws:ResourceTag/mango", ConditionValue: "z" },
      ],
    },
  },
});

app.synth();
