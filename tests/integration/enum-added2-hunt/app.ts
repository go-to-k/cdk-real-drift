import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnScalableTarget, CfnScalingPolicy } from "aws-cdk-lib/aws-applicationautoscaling";
import { CfnApplication as CfnCodeDeployApplication, CfnDeploymentGroup } from "aws-cdk-lib/aws-codedeploy";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import {
  CfnApplication as CfnEbApplication,
  CfnConfigurationTemplate,
} from "aws-cdk-lib/aws-elasticbeanstalk";
import { CfnDetector, CfnFilter } from "aws-cdk-lib/aws-guardduty";
import { ManagedPolicy, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { Bucket } from "aws-cdk-lib/aws-s3";
import {
  CfnMaintenanceWindow,
  CfnMaintenanceWindowTarget,
  CfnMaintenanceWindowTask,
} from "aws-cdk-lib/aws-ssm";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");

// Solution stack names retire over time; verify.sh passes a current one via `-c ss=...`.
const solutionStack =
  (app.node.tryGetContext("ss") as string | undefined) ??
  "64bit Amazon Linux 2023 v4.13.3 running Docker";

const stack = new Stack(app, "CdkrdHunt0803EnumAdded");

const window = new CfnMaintenanceWindow(stack, "Window", {
  name: "cdkrd-hunt-mw-0803",
  allowUnassociatedTargets: false,
  cutoff: 1,
  duration: 2,
  schedule: "rate(7 days)",
});
const target = new CfnMaintenanceWindowTarget(stack, "Target", {
  windowId: window.ref,
  resourceType: "INSTANCE",
  targets: [{ key: "tag:cdkrd", values: ["hunt-0803"] }],
});
new CfnMaintenanceWindowTask(stack, "Task", {
  windowId: window.ref,
  taskType: "RUN_COMMAND",
  taskArn: "AWS-RunShellScript",
  priority: 1,
  targets: [{ key: "WindowTargetIds", values: [target.ref] }],
  maxConcurrency: "1",
  maxErrors: "1",
});

const cdApp = new CfnCodeDeployApplication(stack, "CdApp", {
  applicationName: "cdkrd-hunt-cd-0803",
  computePlatform: "Server",
});
const cdRole = new Role(stack, "CdServiceRole", {
  assumedBy: new ServicePrincipal("codedeploy.amazonaws.com"),
  managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSCodeDeployRole")],
});
// Leave DeploymentStyle and DeploymentConfigName undeclared: their AWS defaults are under test.
new CfnDeploymentGroup(stack, "CdGroup", {
  applicationName: cdApp.ref,
  deploymentGroupName: "cdkrd-hunt-dg-0803",
  serviceRoleArn: cdRole.roleArn,
});

const ebApp = new CfnEbApplication(stack, "EbApp", {
  applicationName: "cdkrd-hunt-eb-0803",
});
const ebTemplate = new CfnConfigurationTemplate(stack, "EbTemplate", {
  applicationName: ebApp.applicationName!,
  solutionStackName: solutionStack,
  optionSettings: [
    {
      namespace: "aws:elasticbeanstalk:environment",
      optionName: "EnvironmentType",
      value: "SingleInstance",
    },
  ],
});
ebTemplate.addDependency(ebApp);

// No autoDeleteObjects: its custom resource is always skipped, which breaks the zero-skip assert.
new Bucket(stack, "EbBundleBucket", {
  bucketName: "cdkrd-hunt-ebbundle-0803-x9z7q",
  removalPolicy: RemovalPolicy.DESTROY,
});

const ddbTable = new Table(stack, "HuntTable", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  billingMode: BillingMode.PROVISIONED,
  readCapacity: 1,
  writeCapacity: 1,
  removalPolicy: RemovalPolicy.DESTROY,
});
const scalingRole = new Role(stack, "ScalingRole", {
  assumedBy: new ServicePrincipal("application-autoscaling.amazonaws.com"),
});
const scalableTarget = new CfnScalableTarget(stack, "ScaleTarget", {
  serviceNamespace: "dynamodb",
  resourceId: `table/${ddbTable.tableName}`,
  scalableDimension: "dynamodb:table:ReadCapacityUnits",
  minCapacity: 1,
  maxCapacity: 2,
  roleArn: scalingRole.roleArn,
});
new CfnScalingPolicy(stack, "ScalePolicy", {
  policyName: "cdkrd-hunt-declared-pol-0803",
  policyType: "TargetTrackingScaling",
  scalingTargetId: scalableTarget.ref,
  targetTrackingScalingPolicyConfiguration: {
    predefinedMetricSpecification: { predefinedMetricType: "DynamoDBReadCapacityUtilization" },
    targetValue: 70,
  },
});
// Keep this target policy-less: DynamoDB allows one TargetTracking policy per metric, and the
// out-of-band probe adds its own here.
new CfnScalableTarget(stack, "WriteScaleTarget", {
  serviceNamespace: "dynamodb",
  resourceId: `table/${ddbTable.tableName}`,
  scalableDimension: "dynamodb:table:WriteCapacityUnits",
  minCapacity: 1,
  maxCapacity: 2,
  roleArn: scalingRole.roleArn,
});

const gdStack = new Stack(app, "CdkrdHunt0803GdEnum");
const detector = new CfnDetector(gdStack, "HuntDetector", { enable: true });
new CfnFilter(gdStack, "HuntFilter", {
  detectorId: detector.ref,
  name: "cdkrd-hunt-declared-filter-0803",
  findingCriteria: { criterion: { severity: { Gte: 7 } } },
});

app.synth();
