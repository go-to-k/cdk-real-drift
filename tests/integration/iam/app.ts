// The declared-inline role lives in a separate stack so single-role queries in the verify scripts
// never see both roles.
import { App, Stack } from "aws-cdk-lib";
import {
  Effect,
  PolicyDocument,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIam");
const role = new Role(stack, "TestRole", {
  assumedBy: new ServicePrincipal("ec2.amazonaws.com"),
  description: "cdk-real-drift IAM integration test role",
});
role.addToPolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: ["s3:ListAllMyBuckets"],
    resources: ["*"],
  }),
);

const declaredStack = new Stack(app, "CdkRealDriftIntegIamDeclared");
new Role(declaredStack, "DeclaredRole", {
  assumedBy: new ServicePrincipal("ec2.amazonaws.com"),
  description: "cdk-real-drift IAM integration test role with a DECLARED inline policy",
  inlinePolicies: {
    DeclaredPolicy: new PolicyDocument({
      statements: [
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ["s3:ListAllMyBuckets"],
          resources: ["*"],
        }),
      ],
    }),
  },
});

app.synth();
