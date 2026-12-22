import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";
import { Topic } from "aws-cdk-lib/aws-sns";
import { Queue } from "aws-cdk-lib/aws-sqs";
import { Bucket } from "aws-cdk-lib/aws-s3";
import { Repository, TagMutability } from "aws-cdk-lib/aws-ecr";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRevertMulti");

new Queue(stack, "Queue", { visibilityTimeout: Duration.seconds(30) });

new Topic(stack, "Topic", { displayName: "original-name" });

new Function(stack, "Fn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ statusCode: 200 });"),
  timeout: Duration.seconds(10),
});

new Bucket(stack, "Bucket", { versioned: true, removalPolicy: RemovalPolicy.DESTROY });

new Repository(stack, "Repo", {
  imageTagMutability: TagMutability.IMMUTABLE,
  removalPolicy: RemovalPolicy.DESTROY,
  emptyOnDelete: true,
});

app.synth();
