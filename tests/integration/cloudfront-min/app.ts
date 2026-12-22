import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnDistribution } from "aws-cdk-lib/aws-cloudfront";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegCloudFrontMin");

new CfnDistribution(stack, "HuntMinDist", {
  distributionConfig: {
    enabled: true,
    defaultCacheBehavior: {
      targetOriginId: "origin1",
      viewerProtocolPolicy: "allow-all",
      cachePolicyId: "658327ea-f89d-4fab-a63d-7e88639e58f6",
    },
    origins: [
      {
        id: "origin1",
        domainName: "example.org",
        customOriginConfig: { originProtocolPolicy: "https-only" },
      },
    ],
  },
});
