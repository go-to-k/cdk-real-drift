import { App, Stack } from "aws-cdk-lib";
import { CfnWorkflow } from "aws-cdk-lib/aws-glue";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlueWorkflowReadgap");

new CfnWorkflow(stack, "Workflow", {
  name: "cdkrd-workflow",
  description: "cdkrd glue-workflow read-gap probe",
  maxConcurrentRuns: 3,
  defaultRunProperties: {
    env: "test",
    team: "data",
  },
});

app.synth();
