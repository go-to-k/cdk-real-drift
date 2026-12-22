import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { CfnStateMachine } from "aws-cdk-lib/aws-stepfunctions";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSfnDefinitionObject");

const role = new Role(stack, "SfnRole", {
  assumedBy: new ServicePrincipal("states.amazonaws.com"),
});

void PolicyStatement;

// Use `definition` (object), not definitionString: the object shape in the template is under test.
new CfnStateMachine(stack, "Machine", {
  roleArn: role.roleArn,
  stateMachineName: "cdkrd-fp-def-object",
  definition: {
    StartAt: "Pass1",
    States: {
      Pass1: { Type: "Pass", Result: { ok: true }, Next: "Pass2" },
      Pass2: { Type: "Pass", End: true },
    },
  },
});

app.synth();
