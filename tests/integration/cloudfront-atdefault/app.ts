import { App, Stack } from "aws-cdk-lib";
import { Distribution, ViewerProtocolPolicy } from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin } from "aws-cdk-lib/aws-cloudfront-origins";

const app = new App();
const stack = new Stack(app, "CdkrdIntegCfAtDefault");

new Distribution(stack, "Cdn", {
  defaultBehavior: {
    origin: new HttpOrigin("example.com"),
    viewerProtocolPolicy: ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
  },
  comment: "cdkrd cf atDefault fixture",
});

app.synth();
