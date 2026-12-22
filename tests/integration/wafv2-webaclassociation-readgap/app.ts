import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { UserPool } from "aws-cdk-lib/aws-cognito";
import { CfnWebACL, CfnWebACLAssociation } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegWafv2WebaclassociationReadgap");

const acl = new CfnWebACL(stack, "Acl", {
  scope: "REGIONAL",
  defaultAction: { allow: {} },
  visibilityConfig: {
    cloudWatchMetricsEnabled: true,
    metricName: "cdkrdReadgapAcl",
    sampledRequestsEnabled: true,
  },
});

const pool = new UserPool(stack, "Pool", {
  removalPolicy: RemovalPolicy.DESTROY,
});

new CfnWebACLAssociation(stack, "Assoc", {
  resourceArn: pool.userPoolArn,
  webAclArn: acl.attrArn,
});

app.synth();
