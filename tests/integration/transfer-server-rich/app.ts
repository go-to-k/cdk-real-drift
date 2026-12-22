import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal, PolicyStatement } from "aws-cdk-lib/aws-iam";
import { CfnServer } from "aws-cdk-lib/aws-transfer";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegTransferServerRich");

const loggingRole = new Role(stack, "LoggingRole", {
  assumedBy: new ServicePrincipal("transfer.amazonaws.com"),
});
loggingRole.addToPolicy(
  new PolicyStatement({
    actions: [
      "logs:CreateLogStream",
      "logs:DescribeLogStreams",
      "logs:CreateLogGroup",
      "logs:PutLogEvents",
    ],
    resources: ["*"],
  }),
);

new CfnServer(stack, "Server", {
  identityProviderType: "SERVICE_MANAGED",
  endpointType: "PUBLIC",
  protocols: ["SFTP"],
  loggingRole: loggingRole.roleArn,
  // securityPolicyName is omitted on purpose: the AWS-assigned default is under test.
});

app.synth();
