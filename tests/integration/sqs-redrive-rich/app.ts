import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";
import { Queue, QueueEncryption, RedrivePermission } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSqsRedriveRich");

const key = new Key(stack, "Key", { removalPolicy: RemovalPolicy.DESTROY });

// allow-all RedriveAllowPolicy avoids a circular ref.
const dlq = new Queue(stack, "Dlq", {
  encryption: QueueEncryption.KMS,
  encryptionMasterKey: key,
  dataKeyReuse: Duration.minutes(10),
  redriveAllowPolicy: {
    redrivePermission: RedrivePermission.ALLOW_ALL,
  },
});

new Queue(stack, "Main", {
  encryption: QueueEncryption.KMS,
  encryptionMasterKey: key,
  visibilityTimeout: Duration.seconds(45),
  deadLetterQueue: {
    queue: dlq,
    maxReceiveCount: 5,
  },
});

app.synth();
