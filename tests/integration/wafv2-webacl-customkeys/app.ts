import { App, Stack } from "aws-cdk-lib";
import { CfnWebACL } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegWafv2WebAclCustomKeys");

const noneTransform = [{ priority: 0, type: "NONE" }];

new CfnWebACL(stack, "WebAcl", {
  name: "cdkrd-integ-webacl-customkeys",
  scope: "REGIONAL",
  defaultAction: { allow: {} },
  visibilityConfig: {
    sampledRequestsEnabled: true,
    cloudWatchMetricsEnabled: true,
    metricName: "cdkrdWebAclCustomKeys",
  },
  rules: [
    {
      name: "rate-custom-keys",
      priority: 0,
      action: { block: {} },
      visibilityConfig: {
        sampledRequestsEnabled: true,
        cloudWatchMetricsEnabled: true,
        metricName: "rateCustomKeys",
      },
      statement: {
        rateBasedStatement: {
          limit: 2000,
          aggregateKeyType: "CUSTOM_KEYS",
          // Deliberately non-sorted by discriminator key.
          customKeys: [
            { uriPath: { textTransformations: noneTransform } },
            { header: { name: "x-region", textTransformations: noneTransform } },
            { httpMethod: {} },
            { cookie: { name: "session", textTransformations: noneTransform } },
            { queryArgument: { name: "lang", textTransformations: noneTransform } },
          ],
        },
      },
    },
  ],
});

app.synth();
