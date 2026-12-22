import { App, Stack } from "aws-cdk-lib";
import { Vpc } from "aws-cdk-lib/aws-ec2";
import {
  ApplicationLoadBalancer,
  ApplicationProtocol,
  ListenerAction,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkrdIntegElbv2ListenerAdded");

const vpc = new Vpc(stack, "Vpc", { maxAzs: 2, natGateways: 0 });
const alb = new ApplicationLoadBalancer(stack, "Alb", { vpc, internetFacing: false });

alb.addListener("DeclaredListener", {
  port: 80,
  protocol: ApplicationProtocol.HTTP,
  defaultAction: ListenerAction.fixedResponse(200, {
    contentType: "text/plain",
    messageBody: "ok",
  }),
});

app.synth();
