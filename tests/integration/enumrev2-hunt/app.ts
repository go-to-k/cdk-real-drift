import { App, Stack, Tags } from "aws-cdk-lib";
import {
  CfnApplication as CfnEbApplication,
  CfnConfigurationTemplate,
} from "aws-cdk-lib/aws-elasticbeanstalk";
import {
  CfnMaintenanceWindow,
  CfnMaintenanceWindowTarget,
  CfnMaintenanceWindowTask,
} from "aws-cdk-lib/aws-ssm";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");

// Solution stack names retire over time; verify.sh passes a current one via `-c ss=...`.
const solutionStack =
  (app.node.tryGetContext("ss") as string | undefined) ??
  "64bit Amazon Linux 2023 v4.13.3 running Docker";

const stack = new Stack(app, "CdkrdHuntEnumRev0809");

const window = new CfnMaintenanceWindow(stack, "Window", {
  name: "cdkrd-hunt-mw-0809b",
  allowUnassociatedTargets: false,
  cutoff: 1,
  duration: 2,
  schedule: "rate(7 days)",
});
const target = new CfnMaintenanceWindowTarget(stack, "Target", {
  windowId: window.ref,
  resourceType: "INSTANCE",
  targets: [{ key: "tag:cdkrd", values: ["hunt-0809b"] }],
});
new CfnMaintenanceWindowTask(stack, "Task", {
  windowId: window.ref,
  taskType: "RUN_COMMAND",
  taskArn: "AWS-RunShellScript",
  priority: 1,
  targets: [{ key: "WindowTargetIds", values: [target.ref] }],
  maxConcurrency: "1",
  maxErrors: "1",
});

const ebApp = new CfnEbApplication(stack, "EbApp", {
  applicationName: "cdkrd-hunt-eb-0809b",
});
const ebTemplate = new CfnConfigurationTemplate(stack, "EbTemplate", {
  applicationName: ebApp.applicationName!,
  solutionStackName: solutionStack,
  optionSettings: [
    {
      namespace: "aws:elasticbeanstalk:environment",
      optionName: "EnvironmentType",
      value: "SingleInstance",
    },
  ],
});
ebTemplate.addDependency(ebApp);

app.synth();
