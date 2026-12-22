// ReportGroup Name stays undeclared to exercise the generated-name fold.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnReportGroup } from "aws-cdk-lib/aws-codebuild";
import { CfnSecurityConfiguration } from "aws-cdk-lib/aws-glue";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegReportGroupSecConfigMin");

new CfnReportGroup(stack, "HuntReportGroup", {
  type: "TEST",
  exportConfig: {
    exportConfigType: "NO_EXPORT",
  },
});

new CfnSecurityConfiguration(stack, "HuntSecConfig", {
  name: "cdkrd-hunt-glue-secconfig",
  encryptionConfiguration: {
    s3Encryptions: [{ s3EncryptionMode: "SSE-S3" }],
  },
});
