// Declare only what CloudFormation requires: the undeclared surface is what is under test.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnFunction } from "aws-cdk-lib/aws-lambda";
import { CfnRepository } from "aws-cdk-lib/aws-ecr";
import { CfnStateMachine } from "aws-cdk-lib/aws-stepfunctions";
import { CfnStream } from "aws-cdk-lib/aws-kinesis";
import { CfnRole } from "aws-cdk-lib/aws-iam";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntEcho0714");

const lambdaRole = new CfnRole(stack, "LambdaRole", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "lambda.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    ],
  },
});
new CfnFunction(stack, "Fn", {
  code: { zipFile: "exports.handler = async () => 'ok';" },
  handler: "index.handler",
  runtime: "nodejs20.x",
  role: lambdaRole.attrArn,
});

new CfnRepository(stack, "Repo", {});

const sfnRole = new CfnRole(stack, "SfnRole", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "states.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    ],
  },
});
new CfnStateMachine(stack, "Sm", {
  roleArn: sfnRole.attrArn,
  definitionString: JSON.stringify({
    StartAt: "Done",
    States: { Done: { Type: "Pass", End: true } },
  }),
});

new CfnStream(stack, "Stream", {
  streamModeDetails: { streamMode: "ON_DEMAND" },
});

app.synth();
