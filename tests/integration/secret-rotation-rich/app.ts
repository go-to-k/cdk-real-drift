// The rotation Lambda is a dummy: it is not invoked while rotateImmediatelyOnUpdate is false.
import { App, Duration, Stack } from "aws-cdk-lib";
import { Code, Function, Runtime } from "aws-cdk-lib/aws-lambda";
import { RotationSchedule, Secret } from "aws-cdk-lib/aws-secretsmanager";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSecretRotationRich");

const secret = new Secret(stack, "Secret", {
  description: "cdk-real-drift integ rotated secret",
});

const rotationFn = new Function(stack, "RotationFn", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline("exports.handler = async () => ({ ok: true });"),
});

new RotationSchedule(stack, "Rotation", {
  secret,
  rotationLambda: rotationFn,
  automaticallyAfter: Duration.days(30),
  rotateImmediatelyOnUpdate: false,
});

app.synth();
