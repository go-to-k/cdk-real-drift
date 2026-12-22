import { App, Stack } from "aws-cdk-lib";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSecretReplicaRegions");

new Secret(stack, "Secret", {
  secretName: "cdkrd-secret-replica-regions",
  // Deliberately non-sorted.
  replicaRegions: [
    { region: "us-west-2" },
    { region: "eu-west-1" },
  ],
});

app.synth();
