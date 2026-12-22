// SES inbound receipt rules exist only in us-east-1, us-west-2 and eu-west-1.
import { App, Stack } from "aws-cdk-lib";
import { CfnReceiptFilter, CfnReceiptRule, CfnReceiptRuleSet } from "aws-cdk-lib/aws-ses";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSesReceiptReadGap");

const ruleSet = new CfnReceiptRuleSet(stack, "RuleSet", {
  ruleSetName: "cdkrd-integ-receipt-rule-set",
});

// tlsPolicy and scanEnabled are left undeclared on purpose.
const rule = new CfnReceiptRule(stack, "Rule", {
  ruleSetName: ruleSet.ref,
  rule: {
    name: "cdkrd-integ-receipt-rule",
    enabled: true,
    recipients: ["example.com"],
    actions: [
      { addHeaderAction: { headerName: "X-Cdkrd", headerValue: "integ" } },
      { stopAction: { scope: "RuleSet" } },
    ],
  },
});
rule.addDependency(ruleSet);

new CfnReceiptFilter(stack, "Filter", {
  filter: {
    name: "cdkrd-integ-receipt-filter",
    ipFilter: { policy: "Block", cidr: "10.0.0.0/24" },
  },
});

app.synth();
