import { App, Duration, Stack } from "aws-cdk-lib";
import { Bucket, HttpMethods } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegS3ConfigOmit");

new Bucket(stack, "Bucket", {
  cors: [
    {
      allowedMethods: [HttpMethods.GET],
      allowedOrigins: ["https://example.com"],
      allowedHeaders: ["*"],
    },
  ],
  lifecycleRules: [{ id: "expire-90", expiration: Duration.days(90) }],
});

app.synth();
