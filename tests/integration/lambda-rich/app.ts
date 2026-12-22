import { App, Duration, RemovalPolicy, Size, Stack } from "aws-cdk-lib";
import {
  Architecture,
  Code,
  Function as LambdaFunction,
  FunctionUrlAuthType,
  HttpMethod,
  Runtime,
  Tracing,
} from "aws-cdk-lib/aws-lambda";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLambdaRich");

const logGroup = new LogGroup(stack, "Logs", {
  retention: RetentionDays.TWO_WEEKS,
  removalPolicy: RemovalPolicy.DESTROY,
});

const fn = new LambdaFunction(stack, "Handler", {
  runtime: Runtime.NODEJS_20_X,
  architecture: Architecture.ARM_64,
  handler: "index.handler",
  code: Code.fromInline("export const handler = async () => ({ ok: true });"),
  memorySize: 256,
  timeout: Duration.seconds(15),
  ephemeralStorageSize: Size.mebibytes(1024),
  tracing: Tracing.ACTIVE,
  // reservedConcurrentExecutions is omitted on purpose: deploy fails in accounts with the small
  // default concurrency limit.
  description: "cdkrd lambda-rich test handler",
  environment: {
    STAGE: "test",
    FEATURE_FLAG: "on",
  },
  logGroup,
});

fn.addFunctionUrl({
  authType: FunctionUrlAuthType.NONE,
  cors: {
    allowedOrigins: ["https://example.com"],
    allowedMethods: [HttpMethod.GET, HttpMethod.POST],
    allowedHeaders: ["content-type"],
    maxAge: Duration.minutes(5),
  },
});

app.synth();
