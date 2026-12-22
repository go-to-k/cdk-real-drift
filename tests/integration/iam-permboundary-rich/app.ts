import { App, Stack } from "aws-cdk-lib";
import {
  CfnGroup,
  CfnRole,
  CfnUser,
  ManagedPolicy,
  PolicyDocument,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegIamPermBoundaryRich");

// PolicyNames are deliberately non-alphabetical: AWS returns inline Policies sorted by PolicyName.
const inlinePoliciesL1 = () => [
  {
    policyName: "readObjects",
    policyDocument: new PolicyDocument({
      statements: [
        new PolicyStatement({ actions: ["s3:GetObject", "s3:ListBucket"], resources: ["*"] }),
      ],
    }),
  },
  {
    policyName: "describeOnly",
    policyDocument: new PolicyDocument({
      statements: [
        new PolicyStatement({
          actions: ["ec2:DescribeInstances", "ec2:DescribeTags"],
          resources: ["*"],
        }),
      ],
    }),
  },
];

const role = new Role(stack, "BoundedRole", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
  path: "/cdkrd/",
  description: "cdkrd iam-permboundary-rich test role",
  permissionsBoundary: ManagedPolicy.fromAwsManagedPolicyName("ReadOnlyAccess"),
});
(role.node.defaultChild as CfnRole).policies = inlinePoliciesL1();

new CfnUser(stack, "InlineUser", { path: "/cdkrd/", policies: inlinePoliciesL1() });
new CfnGroup(stack, "InlineGroup", { path: "/cdkrd/", policies: inlinePoliciesL1() });

app.synth();
