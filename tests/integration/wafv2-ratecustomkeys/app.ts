import { App, Stack } from "aws-cdk-lib";
import { CfnRuleGroup } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegWafv2RateCustomKeys");

const noneTransform = [{ priority: 0, type: "NONE" }];

new CfnRuleGroup(stack, "RuleGroup", {
  name: "cdkrd-integ-rate-customkeys",
  scope: "REGIONAL",
  capacity: 500,
  visibilityConfig: {
    sampledRequestsEnabled: true,
    cloudWatchMetricsEnabled: true,
    metricName: "cdkrdRateCustomKeys",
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
