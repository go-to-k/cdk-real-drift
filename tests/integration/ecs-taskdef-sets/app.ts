import { App, Stack } from "aws-cdk-lib";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsTaskDefSets");

new CfnTaskDefinition(stack, "TaskDef", {
  family: "cdkrd-ecs-taskdef-sets",
  networkMode: "bridge",
  requiresCompatibilities: ["EC2"],
  cpu: "256",
  memory: "512",
  // Keep placement constraints non-sorted: reorder probe.
  placementConstraints: [
    { type: "memberOf", expression: "attribute:ecs.os-type == linux" },
    { type: "memberOf", expression: "attribute:ecs.instance-type =~ t3.*" },
  ],
  containerDefinitions: [
    {
      name: "init",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: false,
      memoryReservation: 64,
    },
    {
      name: "logger",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: false,
      memoryReservation: 64,
    },
    {
      name: "app",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: true,
      memoryReservation: 256,
      // Keep logger before init (non-sorted ContainerName): reorder probe.
      dependsOn: [
        { containerName: "logger", condition: "START" },
        { containerName: "init", condition: "START" },
      ],
      // Keep links non-sorted: reorder probe.
      links: ["logger:log", "init:setup"],
      // Keep hosts non-sorted by Hostname: reorder probe.
      extraHosts: [
        { hostname: "zeta.internal", ipAddress: "10.0.0.9" },
        { hostname: "alpha.internal", ipAddress: "10.0.0.8" },
      ],
      // Keep security options non-sorted: reorder probe.
      dockerSecurityOptions: ["label:user:nginx", "label:role:webapp"],
      // Keep DNS servers non-sorted: reorder probe.
      dnsServers: ["10.0.0.3", "10.0.0.2"],
    },
  ],
});

app.synth();
