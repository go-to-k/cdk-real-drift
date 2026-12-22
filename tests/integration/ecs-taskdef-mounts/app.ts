import { App, Stack } from "aws-cdk-lib";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsTaskDefMounts");

new CfnTaskDefinition(stack, "TaskDef", {
  family: "cdkrd-ecs-taskdef-mounts",
  networkMode: "bridge",
  requiresCompatibilities: ["EC2"],
  cpu: "256",
  memory: "512",
  volumes: [{ name: "cache" }, { name: "data" }],
  containerDefinitions: [
    {
      name: "app",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: true,
      memoryReservation: 256,
      mountPoints: [
        { sourceVolume: "cache", containerPath: "/cache", readOnly: false },
        { sourceVolume: "data", containerPath: "/data", readOnly: true },
      ],
      // Keep namespaces non-sorted: reorder probe.
      systemControls: [
        { namespace: "net.ipv4.tcp_keepalive_time", value: "600" },
        { namespace: "net.core.somaxconn", value: "1024" },
      ],
    },
    {
      name: "logger",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: false,
      memoryReservation: 64,
    },
    {
      name: "sidecar",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: false,
      memoryReservation: 64,
      // Keep logger before app (non-sorted SourceContainer): reorder probe.
      volumesFrom: [
        { sourceContainer: "logger", readOnly: true },
        { sourceContainer: "app", readOnly: false },
      ],
    },
  ],
});

app.synth();
