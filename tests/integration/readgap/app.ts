// The explicit secret name lets the cleanup trap force-delete it.
import { App, RemovalPolicy, SecretValue, Stack } from "aws-cdk-lib";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegReadGap");

new Secret(stack, "GapSecret", {
  secretName: "cdkrd-integ-readgap",
  secretStringValue: SecretValue.unsafePlainText("integ-write-only-value"),
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
