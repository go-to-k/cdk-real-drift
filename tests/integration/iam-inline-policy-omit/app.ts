// The policy is declared inline on the Role, not as a sibling AWS::IAM::Policy, so the role-level
// compare is exercised.
import { App, Stack } from "aws-cdk-lib";
import { CfnRole } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIamInlinePolicyOmit");

new CfnRole(stack, "Role", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "ec2.amazonaws.com" },
        Action: "sts:AssumeRole",
      },
    ],
  },
  policies: [
    {
      policyName: "cdkrd-inline-1",
      policyDocument: {
        Version: "2012-10-17",
        Statement: [{ Effect: "Allow", Action: "s3:GetObject", Resource: "*" }],
      },
    },
  ],
});

app.synth();
