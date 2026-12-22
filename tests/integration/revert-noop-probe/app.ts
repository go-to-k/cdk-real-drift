import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnQueue } from "aws-cdk-lib/aws-sqs";
import { CfnFunction, CfnUrl } from "aws-cdk-lib/aws-lambda";
import { CfnTable } from "aws-cdk-lib/aws-dynamodb";
import { CfnRole } from "aws-cdk-lib/aws-iam";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntRevertNoop0714");

new CfnQueue(stack, "Queue", {});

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
const fn = new CfnFunction(stack, "Fn", {
  code: { zipFile: "exports.handler = async () => 'ok';" },
  handler: "index.handler",
  runtime: "nodejs20.x",
  role: lambdaRole.attrArn,
});
new CfnUrl(stack, "Url", {
  targetFunctionArn: fn.attrArn,
  authType: "NONE",
});

new CfnTable(stack, "Table", {
  billingMode: "PAY_PER_REQUEST",
  attributeDefinitions: [{ attributeName: "pk", attributeType: "S" }],
  keySchema: [{ attributeName: "pk", keyType: "HASH" }],
});

app.synth();
