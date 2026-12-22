import { App, Stack } from "aws-cdk-lib";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import { SqsEventSource } from "aws-cdk-lib/aws-lambda-event-sources";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkrdIntegLambdaEsmAdded");

const fn = new LambdaFunction(stack, "Fn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => {};"),
});

const declared = new Queue(stack, "QueueDeclared");
fn.addEventSource(new SqsEventSource(declared));

// Queues for the out-of-band mappings. Without consume access, CreateEventSourceMapping's SQS
// access check fails.
for (const id of ["QueueRecord", "QueueRevert"]) {
  const q = new Queue(stack, id);
  q.grantConsumeMessages(fn);
}

app.synth();
