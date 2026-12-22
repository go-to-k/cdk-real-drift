import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  ApplicationListenerRule,
  ApplicationLoadBalancer,
  ListenerAction,
  ListenerCondition,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbv2ListenerRuleRich");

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

new ApplicationListenerRule(stack, "Rule", {
  listener,
  priority: 10,
  // AWS caps a rule at 5 condition values total, across all conditions.
  conditions: [
    ListenerCondition.pathPatterns(["/api/*", "/v2/*"]),
    ListenerCondition.hostHeaders(["example.com", "www.example.com"]),
    ListenerCondition.httpHeader("X-Custom", ["a"]),
  ],
  action: ListenerAction.fixedResponse(200, { contentType: "text/plain", messageBody: "ok" }),
});

app.synth();
