import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnRestoreTestingPlan } from "aws-cdk-lib/aws-backup";
import { CfnAppMonitor } from "aws-cdk-lib/aws-rum";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0722Rc6");

new CfnRestoreTestingPlan(stack, "HuntRtp", {
  restoreTestingPlanName: "cdkrd_hunt0722_rtp",
  scheduleExpression: "cron(0 5 ? * MON *)",
  recoveryPointSelection: {
    algorithm: "LATEST_WITHIN_WINDOW",
    includeVaults: ["*"],
    recoveryPointTypes: ["SNAPSHOT"],
  },
});

new CfnAppMonitor(stack, "HuntRumMonitor", {
  name: "cdkrd-hunt0722-rum",
  domain: "cdkrd-hunt.example.com",
});

app.synth();
