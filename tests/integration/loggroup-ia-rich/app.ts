import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { LogGroup, LogGroupClass, RetentionDays } from "aws-cdk-lib/aws-logs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegLogGroupIaRich");

new LogGroup(stack, "Logs", {
  logGroupClass: LogGroupClass.INFREQUENT_ACCESS,
  retention: RetentionDays.TWO_WEEKS,
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
