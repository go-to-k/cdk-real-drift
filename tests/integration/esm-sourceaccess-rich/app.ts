// Do not VPC-attach the ESM: its Lambda ENIs stay in-use 20-40 min and make stack deletion fail.
import { App, Stack } from "aws-cdk-lib";
import { CfnFunction, CfnEventSourceMapping } from "aws-cdk-lib/aws-lambda";
import { CfnRole } from "aws-cdk-lib/aws-iam";
import { CfnSecret } from "aws-cdk-lib/aws-secretsmanager";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEsmSourceaccessRich");

const secret = new CfnSecret(stack, "KafkaAuth", {
  name: "cdkrd-esm-kafka-auth",
  secretString: JSON.stringify({ username: "cdkrd", password: "cdkrd-placeholder" }),
});

const role = new CfnRole(stack, "FnRole", {
  assumeRolePolicyDocument: {
    Version: "2012-10-17",
    Statement: [
      { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" },
    ],
  },
  managedPolicyArns: ["arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"],
  policies: [
    {
      policyName: "esm",
      policyDocument: {
        Version: "2012-10-17",
        Statement: [
          { Effect: "Allow", Action: ["secretsmanager:GetSecretValue"], Resource: secret.ref },
        ],
      },
    },
  ],
});

const fn = new CfnFunction(stack, "Fn", {
  functionName: "cdkrd-esm-consumer",
  runtime: "python3.12",
  handler: "index.handler",
  role: role.attrArn,
  code: { zipFile: "def handler(e, c):\n    return None\n" },
});

new CfnEventSourceMapping(stack, "Esm", {
  functionName: fn.ref,
  selfManagedEventSource: {
    // Keep b-2 before b-1: Lambda may reorder brokers, and this probes for that false positive.
    endpoints: { kafkaBootstrapServers: ["b-2.cdkrd.example.com:9092", "b-1.cdkrd.example.com:9092"] },
  },
  topics: ["cdkrd-topic"],
  startingPosition: "TRIM_HORIZON",
  batchSize: 100,
  sourceAccessConfigurations: [{ type: "SASL_SCRAM_512_AUTH", uri: secret.ref }],
});
