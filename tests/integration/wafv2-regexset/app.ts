import { App, Stack } from "aws-cdk-lib";
import { CfnRegexPatternSet } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegWafv2Regexset");

new CfnRegexPatternSet(stack, "RegexSet", {
  name: "cdkrd-regexset",
  scope: "REGIONAL",
  // Deliberately scrambled: sorted order would be alpha, mango, zebra.
  regularExpressionList: ["^/zebra/.*$", "^/alpha/.*$", "^/mango/.*$"],
});

app.synth();
