import { App, Stack } from "aws-cdk-lib";
import {
  Compatibility,
  ContainerDefinition,
  ContainerImage,
  TaskDefinition,
} from "aws-cdk-lib/aws-ecs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcsEnvOrder");

const taskDef = new TaskDefinition(stack, "TaskDef", {
  compatibility: Compatibility.FARGATE,
  cpu: "256",
  memoryMiB: "512",
});

new ContainerDefinition(stack, "Container", {
  taskDefinition: taskDef,
  image: ContainerImage.fromRegistry("public.ecr.aws/docker/library/busybox:latest"),
  // Keep non-alphabetical: env reorder probe.
  environment: {
    ZEBRA: "z",
    ALPHA: "a",
    MIKE: "m",
    BRAVO: "b",
    YANKEE: "y",
    CHARLIE: "c",
  },
});

app.synth();
