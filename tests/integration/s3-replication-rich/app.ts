import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { Bucket, StorageClass } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegS3ReplicationRich");

const dest = new Bucket(stack, "Dest", {
  versioned: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const source = new Bucket(stack, "Source", {
  versioned: true,
  removalPolicy: RemovalPolicy.DESTROY,
  replicationRules: [
    {
      destination: dest,
      priority: 1,
      id: "logs-rule",
      storageClass: StorageClass.INFREQUENT_ACCESS,
      deleteMarkerReplication: false,
      replicaModifications: true,
      filter: { prefix: "logs/" },
    },
  ],
});

Tags.of(source).add("team", "platform");

app.synth();
