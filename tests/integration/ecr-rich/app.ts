import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import {
  Repository,
  RepositoryEncryption,
  TagMutability,
} from "aws-cdk-lib/aws-ecr";
import { Key } from "aws-cdk-lib/aws-kms";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEcrRich");

const key = new Key(stack, "RepoKey", {
  enableKeyRotation: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const repo = new Repository(stack, "Images", {
  imageScanOnPush: true,
  imageTagMutability: TagMutability.IMMUTABLE,
  encryption: RepositoryEncryption.KMS,
  encryptionKey: key,
  emptyOnDelete: true,
  removalPolicy: RemovalPolicy.DESTROY,
});
repo.addLifecycleRule({ maxImageCount: 10, description: "keep last 10 images" });
Tags.of(repo).add("team", "platform");
Tags.of(repo).add("cost-center", "1234");

app.synth();
