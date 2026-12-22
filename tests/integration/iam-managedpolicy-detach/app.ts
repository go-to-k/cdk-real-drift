// Roles are created outside the stack so no in-stack ManagedPolicyArns mirrors the attachment;
// unionRoleArn is attached out of band.
import { App, Stack } from "aws-cdk-lib";
import { ManagedPolicy, PolicyStatement, Role } from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIamManagedPolicyDetach");

const declaredRoleArn = stack.node.tryGetContext("declaredRoleArn") as string;
if (!declaredRoleArn) throw new Error("pass -c declaredRoleArn=<arn>");

const declaredRole = Role.fromRoleArn(stack, "DeclaredRole", declaredRoleArn);

new ManagedPolicy(stack, "Shared", {
  roles: [declaredRole],
  statements: [
    new PolicyStatement({
      sid: "ListAnything",
      actions: ["s3:ListAllMyBuckets"],
      resources: ["*"],
    }),
  ],
});

app.synth();
