import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnSubnet, CfnVPC } from "aws-cdk-lib/aws-ec2";
import { CfnCluster, CfnService, CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714Fargate");

const vpc = new CfnVPC(stack, "HuntVpc", { cidrBlock: "10.61.0.0/16" });
const subnet = new CfnSubnet(stack, "HuntSubnet", {
  vpcId: vpc.ref,
  cidrBlock: "10.61.0.0/24",
  availabilityZone: "us-east-1a",
});

const cluster = new CfnCluster(stack, "HuntCluster", {});

const taskDef = new CfnTaskDefinition(stack, "HuntTaskDef", {
  requiresCompatibilities: ["FARGATE"],
  networkMode: "awsvpc",
  cpu: "256",
  memory: "512",
  containerDefinitions: [
    {
      name: "app",
      image: "public.ecr.aws/docker/library/busybox:stable",
    },
  ],
});

new CfnService(stack, "HuntFargateSvc", {
  cluster: cluster.ref,
  taskDefinition: taskDef.ref,
  launchType: "FARGATE",
  desiredCount: 0,
  networkConfiguration: {
    awsvpcConfiguration: {
      subnets: [subnet.ref],
    },
  },
});

app.synth();
