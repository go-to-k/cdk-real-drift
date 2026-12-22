// Two stacks isolate create failures. S3ObjectLambda::AccessPoint is omitted: closed to new
// customers.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnRestoreTestingPlan } from "aws-cdk-lib/aws-backup";
import { CfnSecurityConfiguration } from "aws-cdk-lib/aws-emr";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnAPIKey } from "aws-cdk-lib/aws-location";
import { CfnModelPackageGroup, CfnPipeline } from "aws-cdk-lib/aws-sagemaker";
import { CfnDedicatedIpPool } from "aws-cdk-lib/aws-ses";
import { CfnWorkflow } from "aws-cdk-lib/aws-transfer";
import { CfnResourcePolicy } from "aws-cdk-lib/aws-xray";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const rev = app.node.tryGetContext("rev");
if (rev) Tags.of(app).add("cdkrd:rev", String(rev));

const a = new Stack(app, "CdkrdHunt0715MissA");

new CfnSecurityConfiguration(a, "EmrSecConfig", {
  securityConfiguration: {
    EncryptionConfiguration: {
      EnableInTransitEncryption: false,
      EnableAtRestEncryption: false,
    },
  },
});

new CfnWorkflow(a, "TransferWorkflow", {
  // deleteStepDetails is untyped in the L1 and passes through verbatim, so its keys must be
  // CFn-cased.
  steps: [{ type: "DELETE", deleteStepDetails: { Name: "del" } }],
});

new CfnAPIKey(a, "LocationKey", {
  keyName: "cdkrd-hunt-0715-key",
  // The service rejects a key with neither NoExpiry nor ExpireTime.
  noExpiry: true,
  restrictions: {
    allowActions: ["geo:GetMap*"],
    allowResources: [`arn:aws:geo:us-east-1:${a.account}:map/*`],
  },
});

new CfnDedicatedIpPool(a, "SesPool", {
  poolName: "cdkrd-hunt-0715-pool",
});

new CfnResourcePolicy(a, "XrayPolicy", {
  policyName: "cdkrd-hunt-0715-xray",
  policyDocument: JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "sns.amazonaws.com" },
        Action: ["xray:PutTraceSegments", "xray:GetSamplingRules"],
        Resource: "*",
      },
    ],
  }),
});

new CfnRestoreTestingPlan(a, "RestorePlan", {
  restoreTestingPlanName: "cdkrd_hunt_0715_rtp",
  scheduleExpression: "cron(0 5 ? * MON *)",
  recoveryPointSelection: {
    algorithm: "LATEST_WITHIN_WINDOW",
    includeVaults: ["*"],
    recoveryPointTypes: ["SNAPSHOT"],
  },
});

const b = new Stack(app, "CdkrdHunt0715MissB");

new CfnModelPackageGroup(b, "MpGroup", {
  modelPackageGroupName: "cdkrd-hunt-0715-mpg",
});

const smRole = new Role(b, "SmRole", {
  assumedBy: new ServicePrincipal("sagemaker.amazonaws.com"),
});

new CfnPipeline(b, "SmPipeline", {
  pipelineName: "cdkrd-hunt-0715-pipeline",
  roleArn: smRole.roleArn,
  pipelineDefinition: {
    PipelineDefinitionBody: JSON.stringify({
      Version: "2020-12-01",
      Metadata: {},
      Parameters: [],
      Steps: [{ Name: "NoOp", Type: "Fail", Arguments: { ErrorMessage: "noop" } }],
    }),
  },
});

