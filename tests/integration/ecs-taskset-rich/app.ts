import { App, Stack } from "aws-cdk-lib";
import { Vpc, SecurityGroup, SubnetType } from "aws-cdk-lib/aws-ec2";
import {
  Cluster,
  ContainerImage,
  CfnService,
  CfnTaskSet,
  FargateTaskDefinition,
} from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsTaskSetRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC }],
});

const cluster = new Cluster(stack, "Cluster", { vpc });

const taskDef = new FargateTaskDefinition(stack, "TaskDef", {
  cpu: 256,
  memoryLimitMiB: 512,
});
taskDef.addContainer("web", {
  image: ContainerImage.fromRegistry("public.ecr.aws/nginx/nginx:latest"),
  portMappings: [{ containerPort: 80 }],
});

const sg = new SecurityGroup(stack, "TaskSg", { vpc, allowAllOutbound: true });

// A CfnTaskSet requires the EXTERNAL deployment controller; the service holds no task definition.
const service = new CfnService(stack, "Service", {
  cluster: cluster.clusterArn,
  serviceName: "cdkrd-integ-taskset-svc",
  deploymentController: { type: "EXTERNAL" },
  schedulingStrategy: "REPLICA",
});

const taskSet = new CfnTaskSet(stack, "TaskSet", {
  cluster: cluster.clusterArn,
  service: service.attrName,
  taskDefinition: taskDef.taskDefinitionArn,
  launchType: "FARGATE",
  platformVersion: "LATEST",
  scale: { value: 100, unit: "PERCENT" },
  networkConfiguration: {
    awsVpcConfiguration: {
      subnets: vpc.publicSubnets.map((s) => s.subnetId),
      securityGroups: [sg.securityGroupId],
      assignPublicIp: "ENABLED",
    },
  },
});
taskSet.addDependency(service);

app.synth();
