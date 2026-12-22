import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { Key } from "aws-cdk-lib/aws-kms";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSecretsRich");

const key = new Key(stack, "SecretKey", {
  enableKeyRotation: true,
  removalPolicy: RemovalPolicy.DESTROY,
});

const secret = new Secret(stack, "DbCreds", {
  description: "rich secret fixture for cdk-real-drift",
  encryptionKey: key,
  generateSecretString: {
    secretStringTemplate: JSON.stringify({ username: "admin" }),
    generateStringKey: "password",
    excludeCharacters: '"@/\\',
    passwordLength: 24,
  },
  removalPolicy: RemovalPolicy.DESTROY,
});
Tags.of(secret).add("team", "platform");
Tags.of(secret).add("cost-center", "1234");

app.synth();
