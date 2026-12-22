import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnApi } from "aws-cdk-lib/aws-apigatewayv2";
import { CfnScalableTarget } from "aws-cdk-lib/aws-applicationautoscaling";
import { CfnTrail } from "aws-cdk-lib/aws-cloudtrail";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Effect, PolicyStatement, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnStream } from "aws-cdk-lib/aws-kinesisvideo";
import { Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import { Bucket } from "aws-cdk-lib/aws-s3";
import { CfnConfigurationSet } from "aws-cdk-lib/aws-ses";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntRevconv5");
Tags.of(stack).add("cdkrd:rev", String(app.node.tryGetContext("rev") ?? "1"));

const fn = new LambdaFunction(stack, "Fn", {
  runtime: Runtime.NODEJS_22_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => 'ok';"),
});

new CfnApi(stack, "HttpApi", {
  name: "cdkrd-hunt-revconv5-http",
  protocolType: "HTTP",
});

new CfnConfigurationSet(stack, "SesCs", { name: "cdkrd-hunt-revconv5-cs" });

new CfnStream(stack, "Kvs", { name: "cdkrd-hunt-revconv5-kvs" });

// Raw L1 so EventSelectors stays undeclared; the L2 Trail declares management-event selectors.
const trailBucket = new Bucket(stack, "TrailBucket", {
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});
trailBucket.addToResourcePolicy(
  new PolicyStatement({
    sid: "AWSCloudTrailAclCheck",
    effect: Effect.ALLOW,
    principals: [new ServicePrincipal("cloudtrail.amazonaws.com")],
    actions: ["s3:GetBucketAcl"],
    resources: [trailBucket.bucketArn],
  }),
);
trailBucket.addToResourcePolicy(
  new PolicyStatement({
    sid: "AWSCloudTrailWrite",
    effect: Effect.ALLOW,
    principals: [new ServicePrincipal("cloudtrail.amazonaws.com")],
    actions: ["s3:PutObject"],
    resources: [trailBucket.arnForObjects("AWSLogs/*")],
    conditions: { StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" } },
  }),
);
const trail = new CfnTrail(stack, "Trail", {
  trailName: "cdkrd-hunt-revconv5-trail",
  s3BucketName: trailBucket.bucketName,
  isLogging: true,
});
trail.node.addDependency(trailBucket.policy!);

const table = new Table(stack, "ScaleTable", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  billingMode: BillingMode.PROVISIONED,
  removalPolicy: RemovalPolicy.DESTROY,
});
const scalingRole = new Role(stack, "ScalingRole", {
  assumedBy: new ServicePrincipal("application-autoscaling.amazonaws.com"),
});
new CfnScalableTarget(stack, "ScaleTarget", {
  serviceNamespace: "dynamodb",
  resourceId: `table/${table.tableName}`,
  scalableDimension: "dynamodb:table:ReadCapacityUnits",
  minCapacity: 1,
  maxCapacity: 5,
  roleArn: scalingRole.roleArn,
  scheduledActions: [
    // Far-future one-shots never fire; declared order (zebra before alpha) is deliberately
    // non-alphabetical.
    {
      scheduledActionName: "zebra-cdkrd-hunt",
      schedule: "at(2033-01-01T00:00:00)",
      scalableTargetAction: { minCapacity: 1, maxCapacity: 5 },
    },
    {
      scheduledActionName: "alpha-cdkrd-hunt",
      schedule: "at(2033-06-01T00:00:00)",
      scalableTargetAction: { minCapacity: 2, maxCapacity: 4 },
    },
  ],
});

void fn;
