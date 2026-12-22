import { App, Stack } from "aws-cdk-lib";
import { CfnAssociation } from "aws-cdk-lib/aws-ssm";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSsmAssociationRich");

new CfnAssociation(stack, "Assoc", {
  name: "AWS-UpdateSSMAgent",
  associationName: "cdkrd-assoc",
  scheduleExpression: "rate(7 days)",
  targets: [{ key: "tag:cdkrd", values: ["true"] }],
  maxConcurrency: "1",
  maxErrors: "1",
  complianceSeverity: "MEDIUM",
});

app.synth();
