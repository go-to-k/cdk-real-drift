import { App, Stack } from "aws-cdk-lib";
import {
  Artifacts,
  BuildSpec,
  Cache,
  BuildEnvironmentVariableType,
  LocalCacheMode,
  Project,
  Source,
} from "aws-cdk-lib/aws-codebuild";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCodeBuildEnvCache");
const bucket = new Bucket(stack, "Bucket");

new Project(stack, "Proj", {
  projectName: "cdkrd-envcache-build",
  source: Source.s3({ bucket, path: "source.zip" }),
  artifacts: Artifacts.s3({ bucket, name: "out", includeBuildId: false, packageZip: false }),
  buildSpec: BuildSpec.fromObject({
    version: "0.2",
    phases: { build: { commands: ["echo hi"] } },
  }),
  // Env vars are declared non-alphabetically on purpose (reorder probe).
  environmentVariables: {
    ZED: { value: "z-value", type: BuildEnvironmentVariableType.PLAINTEXT },
    ALPHA: { value: "a-value", type: BuildEnvironmentVariableType.PLAINTEXT },
    MID: { value: "m-value", type: BuildEnvironmentVariableType.PLAINTEXT },
  },
  // Cache modes are declared non-sorted on purpose (reorder probe).
  cache: Cache.local(
    LocalCacheMode.SOURCE,
    LocalCacheMode.DOCKER_LAYER,
    LocalCacheMode.CUSTOM,
  ),
});

app.synth();
