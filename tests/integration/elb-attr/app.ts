import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  ApplicationLoadBalancer,
  ApplicationProtocol,
  ApplicationTargetGroup,
  TargetType,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElbAttr");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const lb = new ApplicationLoadBalancer(stack, "Lb", {
  vpc,
  internetFacing: false,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  loadBalancerName: "cdkrd-elb-attr",
});
lb.setAttribute("idle_timeout.timeout_seconds", "120");

const tg = new ApplicationTargetGroup(stack, "Tg", {
  vpc,
  port: 80,
  protocol: ApplicationProtocol.HTTP,
  targetType: TargetType.IP,
  targetGroupName: "cdkrd-elb-attr-tg",
});
tg.setAttribute("deregistration_delay.timeout_seconds", "30");

lb.addListener("L", { port: 80, defaultTargetGroups: [tg] });

app.synth();
