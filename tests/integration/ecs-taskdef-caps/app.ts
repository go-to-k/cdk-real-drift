import { App, Stack } from "aws-cdk-lib";
import { CfnTaskDefinition } from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsTaskDefCaps");

new CfnTaskDefinition(stack, "TaskDef", {
  family: "cdkrd-ecs-taskdef-caps",
  networkMode: "bridge",
  requiresCompatibilities: ["EC2"],
  cpu: "256",
  memory: "512",
  containerDefinitions: [
    {
      name: "app",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: true,
      memoryReservation: 256,
      // Keep port mappings out of numeric order: set-reorder probe.
      portMappings: [
        { containerPort: 8080, hostPort: 8080, protocol: "tcp" },
        { containerPort: 443, hostPort: 443, protocol: "tcp" },
        { containerPort: 80, hostPort: 80, protocol: "tcp" },
      ],
      // Keep capabilities non-alphabetical: set-reorder probe.
      linuxParameters: {
        capabilities: {
          add: ["SYS_PTRACE", "NET_ADMIN", "SYS_ADMIN"],
          drop: ["MKNOD", "AUDIT_WRITE"],
        },
      },
      ulimits: [
        { name: "nofile", softLimit: 1024, hardLimit: 4096 },
        { name: "nproc", softLimit: 512, hardLimit: 1024 },
      ],
      dnsServers: ["10.0.0.2", "10.0.0.3"],
      dnsSearchDomains: ["beta.example.com", "alpha.example.com"],
    },
    {
      name: "sidecar",
      image: "public.ecr.aws/nginx/nginx:latest",
      essential: false,
      memoryReservation: 128,
      portMappings: [{ containerPort: 9090, hostPort: 9090, protocol: "tcp" }],
    },
  ],
});

app.synth();
