import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  ApplicationListenerRule,
  ApplicationLoadBalancer,
  ListenerAction,
  ListenerCondition,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbv2RuleConditions");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const alb = new ApplicationLoadBalancer(stack, "Alb", { vpc, internetFacing: false });
const listener = alb.addListener("Listener", {
  port: 80,
  defaultAction: ListenerAction.fixedResponse(404, { contentType: "text/plain", messageBody: "nf" }),
});

const respond = ListenerAction.fixedResponse(200, { contentType: "text/plain", messageBody: "ok" });

// Keep CIDRs non-sorted: reorder probe.
new ApplicationListenerRule(stack, "RuleSourceIp", {
  listener,
  priority: 10,
  conditions: [ListenerCondition.sourceIps(["10.3.0.0/16", "10.1.0.0/16", "10.2.0.0/16"])],
  action: respond,
});

// Keep header values non-sorted: reorder probe.
new ApplicationListenerRule(stack, "RuleHttpHeader", {
  listener,
  priority: 20,
  conditions: [ListenerCondition.httpHeader("X-Cdkrd", ["zeta", "alpha", "mike"])],
  action: respond,
});

// Keep query strings non-sorted by Key: reorder probe.
new ApplicationListenerRule(stack, "RuleQueryString", {
  listener,
  priority: 30,
  conditions: [
    ListenerCondition.queryStrings([
      { key: "zeta", value: "1" },
      { key: "alpha", value: "2" },
      { key: "mike", value: "3" },
    ]),
  ],
  action: respond,
});

// Keep HTTP methods non-sorted: control case for the reorder probes.
new ApplicationListenerRule(stack, "RuleMethod", {
  listener,
  priority: 40,
  conditions: [ListenerCondition.httpRequestMethods(["POST", "GET", "DELETE"])],
  action: respond,
});

app.synth();
