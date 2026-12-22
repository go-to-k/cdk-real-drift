import { App, Stack, Tags } from "aws-cdk-lib";
import { DefinitionBody, Pass, StateMachine, Succeed } from "aws-cdk-lib/aws-stepfunctions";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSfn");

const start = new Pass(stack, "Start", { comment: "a pass state" });
const done = new Succeed(stack, "Done");

const sm = new StateMachine(stack, "Machine", {
  definitionBody: DefinitionBody.fromChainable(start.next(done)),
});
Tags.of(sm).add("team", "platform");

app.synth();
