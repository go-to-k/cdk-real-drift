import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnJob } from "aws-cdk-lib/aws-glue";
import { Role, ServicePrincipal, ManagedPolicy } from "aws-cdk-lib/aws-iam";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlueRich");

const scripts = new Bucket(stack, "Scripts", {
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

const role = new Role(stack, "GlueRole", {
  assumedBy: new ServicePrincipal("glue.amazonaws.com"),
  managedPolicies: [
    ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSGlueServiceRole"),
  ],
});

new CfnJob(stack, "Job", {
  name: "cdkrd-integ-glue-rich",
  role: role.roleArn,
  glueVersion: "4.0",
  workerType: "G.1X",
  numberOfWorkers: 2,
  timeout: 10,
  maxRetries: 1,
  description: "cdkrd glue-rich test job",
  command: {
    name: "glueetl",
    pythonVersion: "3",
    scriptLocation: scripts.s3UrlForObject("scripts/etl.py"),
  },
  executionProperty: { maxConcurrentRuns: 1 },
  defaultArguments: {
    "--job-language": "python",
    "--enable-metrics": "true",
    "--enable-continuous-cloudwatch-log": "true",
    "--job-bookmark-option": "job-bookmark-enable",
    "--TempDir": scripts.s3UrlForObject("tmp/"),
  },
  tags: { team: "platform", "cost-center": "1234" },
});

app.synth();
