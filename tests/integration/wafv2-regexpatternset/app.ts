import { App, Stack } from "aws-cdk-lib";
import { CfnRegexPatternSet } from "aws-cdk-lib/aws-wafv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegWafv2RegexPatternSet");

// Regexes are deliberately non-sorted.
new CfnRegexPatternSet(stack, "RegexSet", {
  name: "cdkrd-fp-regexset",
  scope: "REGIONAL",
  regularExpressionList: ["^/zeta", "^/alpha", "^/mike/[0-9]+", "\\.php$"],
});

app.synth();
