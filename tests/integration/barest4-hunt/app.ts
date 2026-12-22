import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnWorkspace } from "aws-cdk-lib/aws-aps";
import { CfnGuardrail } from "aws-cdk-lib/aws-bedrock";
import { CfnTrail } from "aws-cdk-lib/aws-cloudtrail";
import { CfnDomain, CfnRepository } from "aws-cdk-lib/aws-codeartifact";
import { CfnFlowLog, CfnVPC } from "aws-cdk-lib/aws-ec2";
import {
  Effect,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";
import { CfnAppMonitor } from "aws-cdk-lib/aws-rum";
import { CfnBucket, CfnBucketPolicy } from "aws-cdk-lib/aws-s3";
import { CfnCanary } from "aws-cdk-lib/aws-synthetics";
import { CfnWebACL } from "aws-cdk-lib/aws-wafv2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
// `-c rev=2` adds a tag update to every resource to probe post-update echoes.
const rev = app.node.tryGetContext("rev");
if (rev) Tags.of(app).add("cdkrd:rev", String(rev));

const a = new Stack(app, "CdkrdHunt0714Barest4A");

const bucket = new CfnBucket(a, "Bucket", {});

new CfnBucketPolicy(a, "BucketPolicy", {
  bucket: bucket.ref,
  policyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "AWSCloudTrailAclCheck",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: bucket.attrArn,
      },
      {
        Sid: "AWSCloudTrailWrite",
        Effect: "Allow",
        Principal: { Service: "cloudtrail.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: `${bucket.attrArn}/AWSLogs/${a.account}/*`,
        Condition: {
          StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" },
        },
      },
      {
        Sid: "AWSLogDeliveryAclCheck",
        Effect: "Allow",
        Principal: { Service: "delivery.logs.amazonaws.com" },
        Action: "s3:GetBucketAcl",
        Resource: bucket.attrArn,
      },
      {
        Sid: "AWSLogDeliveryWrite",
        Effect: "Allow",
        Principal: { Service: "delivery.logs.amazonaws.com" },
        Action: "s3:PutObject",
        Resource: `${bucket.attrArn}/AWSLogs/${a.account}/*`,
        Condition: {
          StringEquals: { "s3:x-amz-acl": "bucket-owner-full-control" },
        },
      },
    ],
  },
});

const trail = new CfnTrail(a, "Trail", {
  s3BucketName: bucket.ref,
  isLogging: true,
});
trail.addDependency(a.node.findChild("BucketPolicy") as CfnBucketPolicy);

const canaryRole = new Role(a, "CanaryRole", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
});
canaryRole.addToPolicy(
  new PolicyStatement({
    effect: Effect.ALLOW,
    actions: [
      "s3:PutObject",
      "s3:GetObject",
      "s3:GetBucketLocation",
      "s3:ListAllMyBuckets",
      "logs:CreateLogGroup",
      "logs:CreateLogStream",
      "logs:PutLogEvents",
      "cloudwatch:PutMetricData",
    ],
    resources: ["*"],
  }),
);

// rate(0 hour) runs once on start; StartCanaryAfterCreation is undeclared, so it never runs.
new CfnCanary(a, "Canary", {
  name: "cdkrd-hunt-brst4",
  code: {
    handler: "index.handler",
    script: 'exports.handler = async () => "ok";',
  },
  artifactS3Location: `s3://${bucket.ref}/canary`,
  executionRoleArn: canaryRole.roleArn,
  schedule: { expression: "rate(0 hour)" },
  runtimeVersion: "syn-nodejs-puppeteer-16.1",
});

const vpc = new CfnVPC(a, "Vpc", { cidrBlock: "10.61.0.0/24" });

// The service requires TrafficType for a VPC (schema doesn't); MaxAggregationInterval stays
// undeclared.
const flowLog = new CfnFlowLog(a, "FlowLog", {
  resourceId: vpc.ref,
  resourceType: "VPC",
  trafficType: "ALL",
  logDestinationType: "s3",
  logDestination: bucket.attrArn,
});
flowLog.addDependency(a.node.findChild("BucketPolicy") as CfnBucketPolicy);

const b = new Stack(app, "CdkrdHunt0714Barest4B");

new CfnWebACL(b, "WebAcl", {
  defaultAction: { allow: {} },
  scope: "REGIONAL",
  visibilityConfig: {
    cloudWatchMetricsEnabled: false,
    metricName: "cdkrdhuntbrst4",
    sampledRequestsEnabled: false,
  },
});

// The service demands a domain at create; everything else stays undeclared on purpose.
new CfnAppMonitor(b, "Rum", {
  name: "cdkrd-hunt-brst4",
  domain: "example.com",
});

new CfnWorkspace(b, "Aps", {});

const caDomain = new CfnDomain(b, "CaDomain", {
  domainName: "cdkrd-hunt-brst4",
});
const caRepo = new CfnRepository(b, "CaRepo", {
  domainName: "cdkrd-hunt-brst4",
  repositoryName: "cdkrd-hunt-brst4",
});
caRepo.addDependency(caDomain);

// The service rejects a guardrail with no policy; all other settings stay undeclared on purpose.
new CfnGuardrail(b, "Guardrail", {
  name: "cdkrd-hunt-brst4",
  blockedInputMessaging: "Blocked input.",
  blockedOutputsMessaging: "Blocked output.",
  wordPolicyConfig: { wordsConfig: [{ text: "cdkrdblockedword" }] },
});

app.synth();
