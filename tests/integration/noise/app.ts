import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import {
  Effect,
  ManagedPolicy,
  PolicyDocument,
  PolicyStatement,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";
import { Bucket, HttpMethods } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegNoise");

const role = new Role(stack, "NoiseRole", {
  assumedBy: new ServicePrincipal("lambda.amazonaws.com"),
  managedPolicies: [ManagedPolicy.fromAwsManagedPolicyName("ReadOnlyAccess")],
  inlinePolicies: {
    NoisePolicy: new PolicyDocument({
      statements: [
        new PolicyStatement({
          effect: Effect.ALLOW,
          actions: ["s3:GetObject", "s3:PutObject", "s3:ListBucket"],
          resources: ["*"],
          // This aws:* condition key is intentional: it must not be stripped like an aws:* tag.
          conditions: { Bool: { "aws:SecureTransport": "true" } },
        }),
      ],
    }),
  },
});
Tags.of(role).add("team", "platform");
Tags.of(role).add("cost-center", "1234");

const bucket = new Bucket(stack, "NoiseBucket", {
  removalPolicy: RemovalPolicy.DESTROY,
  cors: [
    {
      allowedMethods: [HttpMethods.GET, HttpMethods.PUT],
      allowedOrigins: ["*"],
      allowedHeaders: ["*"],
    },
  ],
});
Tags.of(bucket).add("team", "platform");
Tags.of(bucket).add("cost-center", "1234");

app.synth();
