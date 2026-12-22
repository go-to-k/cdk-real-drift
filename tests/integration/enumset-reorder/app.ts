import { App, Stack } from "aws-cdk-lib";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";
import { CfnUserPool } from "aws-cdk-lib/aws-cognito";
import { CfnHealthCheck } from "aws-cdk-lib/aws-route53";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEnumsetReorder");

// Keep FARGATE before EC2 (non-sorted): reorder probe.
new CfnTaskDefinition(stack, "TaskDef", {
  family: "cdkrd-enumset",
  requiresCompatibilities: ["FARGATE", "EC2"],
  networkMode: "awsvpc",
  cpu: "256",
  memory: "512",
  containerDefinitions: [
    {
      name: "app",
      image: "public.ecr.aws/amazonlinux/amazonlinux:latest",
      essential: true,
    },
  ],
});

// Keep phone_number before email (non-sorted): reorder probe.
new CfnUserPool(stack, "UserPool", {
  userPoolName: "cdkrd-enumset",
  usernameAttributes: ["phone_number", "email"],
});

// Keep Regions non-sorted: reorder probe.
new CfnHealthCheck(stack, "HealthCheck", {
  healthCheckConfig: {
    type: "HTTP",
    fullyQualifiedDomainName: "example.com",
    port: 80,
    resourcePath: "/",
    requestInterval: 30,
    failureThreshold: 3,
    regions: ["us-west-2", "us-east-1", "eu-west-1"],
  },
});

app.synth();
