import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  ApplicationListenerRule,
  ApplicationLoadBalancer,
  ApplicationTargetGroup,
  ListenerAction,
  ListenerCondition,
  TargetType,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbv2RuleValues");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC, cidrMask: 24 }],
});

const alb = new ApplicationLoadBalancer(stack, "Alb", { vpc, internetFacing: false });

const listener = alb.addListener("Listener", {
  port: 80,
  defaultAction: ListenerAction.fixedResponse(404, {
    contentType: "text/plain",
    messageBody: "nf",
  }),
});

const tgA = new ApplicationTargetGroup(stack, "TgA", {
  vpc,
  port: 80,
  targetType: TargetType.IP,
});
const tgB = new ApplicationTargetGroup(stack, "TgB", {
  vpc,
  port: 80,
  targetType: TargetType.IP,
});

new ApplicationListenerRule(stack, "Rule", {
  listener,
  priority: 10,
  // Keep values non-alphabetical (reorder probe); 3 + 2 = 5 is the per-rule cap.
  conditions: [
    ListenerCondition.pathPatterns(["/zebra/*", "/alpha/*", "/mango/*"]),
    ListenerCondition.hostHeaders(["zzz.example.com", "aaa.example.com"]),
  ],
  // Keep target group B before A: reorder probe.
  action: ListenerAction.weightedForward([
    { targetGroup: tgB, weight: 20 },
    { targetGroup: tgA, weight: 10 },
  ]),
});

app.synth();
