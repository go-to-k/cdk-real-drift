import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnGlobalNetwork } from "aws-cdk-lib/aws-networkmanager";
import { CfnRule } from "aws-cdk-lib/aws-rbin";
import { CfnApplication } from "aws-cdk-lib/aws-servicecatalogappregistry";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntMiscBarest0712c");

new CfnRule(stack, "RbinRule", {
  resourceType: "EBS_SNAPSHOT",
  retentionPeriod: { retentionPeriodValue: 7, retentionPeriodUnit: "DAYS" },
});

new CfnGlobalNetwork(stack, "GlobalNetwork", {});

new CfnApplication(stack, "AppRegistryApp", {
  name: "cdkrd-hunt-appreg-0712c",
});

app.synth();
