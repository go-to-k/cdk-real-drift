import { App, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnWorkspace } from "aws-cdk-lib/aws-grafana";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGrafanaRich");

const role = new Role(stack, "GrafanaRole", {
  assumedBy: new ServicePrincipal("grafana.amazonaws.com"),
});

new CfnWorkspace(stack, "Workspace", {
  name: "cdkrd-grafana-rich",
  description: "cdkrd grafana rich",
  accountAccessType: "CURRENT_ACCOUNT",
  authenticationProviders: ["SAML"],
  permissionType: "SERVICE_MANAGED",
  roleArn: role.roleArn,
  dataSources: ["CLOUDWATCH", "PROMETHEUS"],
  notificationDestinations: ["SNS"],
});

app.synth();
