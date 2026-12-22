import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnVPC } from "aws-cdk-lib/aws-ec2";
import { CfnTargetGroup } from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { CfnWebACL } from "aws-cdk-lib/aws-wafv2";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const rev = app.node.tryGetContext("rev");
if (rev) Tags.of(app).add("cdkrd:rev", String(rev));

const s = new Stack(app, "CdkrdHunt0717Variants5");

new CfnWebACL(s, "CfAcl", {
  scope: "CLOUDFRONT",
  defaultAction: { allow: {} },
  visibilityConfig: {
    sampledRequestsEnabled: false,
    cloudWatchMetricsEnabled: false,
    metricName: "cdkrdHunt0717CfAcl",
  },
});

const vpc = new CfnVPC(s, "Vpc", { cidrBlock: "10.62.0.0/16" });

new CfnTargetGroup(s, "UdpTg", {
  protocol: "UDP",
  port: 53,
  vpcId: vpc.ref,
});
new CfnTargetGroup(s, "TlsTg", {
  protocol: "TLS",
  port: 443,
  vpcId: vpc.ref,
});
new CfnTargetGroup(s, "TcpUdpTg", {
  protocol: "TCP_UDP",
  port: 53,
  vpcId: vpc.ref,
});
