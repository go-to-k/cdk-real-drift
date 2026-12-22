import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnFunction } from "aws-cdk-lib/aws-lambda";
import { CfnRole } from "aws-cdk-lib/aws-iam";

const imageUri = process.env.CDKRD_HUNT_IMAGE_URI;
if (!imageUri) throw new Error("CDKRD_HUNT_IMAGE_URI must be set (see verify.sh)");

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntLambdaImg0713");

const role = new CfnRole(stack, "FnRole", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" },
    ],
  },
  managedPolicyArns: ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"],
});

new CfnFunction(stack, "Fn", {
  packageType: "Image",
  code: { imageUri },
  role: role.attrArn,
});

app.synth();
