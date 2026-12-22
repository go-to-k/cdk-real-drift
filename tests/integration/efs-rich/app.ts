import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { CfnFileSystem } from "aws-cdk-lib/aws-efs";
import { Key } from "aws-cdk-lib/aws-kms";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEfsRich");

const key = new Key(stack, "FsKey", {
  enableKeyRotation: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const fs = new CfnFileSystem(stack, "Fs", {
  encrypted: true,
  kmsKeyId: key.keyArn,
  performanceMode: "generalPurpose",
  throughputMode: "bursting",
  backupPolicy: { status: "ENABLED" },
  lifecyclePolicies: [
    { transitionToIa: "AFTER_30_DAYS" },
    { transitionToPrimaryStorageClass: "AFTER_1_ACCESS" },
  ],
  fileSystemProtection: { replicationOverwriteProtection: "ENABLED" },
  fileSystemTags: [
    { key: "team", value: "platform" },
    { key: "cost-center", value: "1234" },
  ],
});
fs.applyRemovalPolicy(RemovalPolicy.DESTROY);

app.synth();
