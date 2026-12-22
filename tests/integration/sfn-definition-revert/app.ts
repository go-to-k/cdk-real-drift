import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnStateMachine } from "aws-cdk-lib/aws-stepfunctions";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSfnDefinitionRevert");

const role = new Role(stack, "Role", {
  assumedBy: new ServicePrincipal("states.amazonaws.com"),
});

new CfnStateMachine(stack, "Sm", {
  roleArn: role.roleArn,
  stateMachineType: "STANDARD",
  definitionString: JSON.stringify({
    Comment: "cdkrd sfn definition revert probe",
    StartAt: "Pass1",
    States: {
      Pass1: { Type: "Pass", Result: { v: 1 }, End: true },
    },
  }),
});

app.synth();
