// Deploy only where GuardDuty and Security Hub are disabled: this stack creates and DELETES them.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDetector } from "aws-cdk-lib/aws-guardduty";
import { CfnHub } from "aws-cdk-lib/aws-securityhub";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegGdSecHubMin");

new CfnDetector(stack, "HuntDetector", { enable: true });

new CfnHub(stack, "HuntHub");
