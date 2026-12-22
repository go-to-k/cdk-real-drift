import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnNamespace, CfnWorkgroup } from "aws-cdk-lib/aws-redshiftserverless";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegRedshiftSlMin");

const ns = new CfnNamespace(stack, "HuntNamespace", {
  namespaceName: "cdkrd-hunt-ns",
});

const wg = new CfnWorkgroup(stack, "HuntWorkgroup", {
  workgroupName: "cdkrd-hunt-wg",
  namespaceName: "cdkrd-hunt-ns",
});
wg.addDependency(ns);
