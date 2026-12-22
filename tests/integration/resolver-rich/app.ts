// Single Do53: multi-protocol endpoints reject rules. No trailing dot on DomainName and unsorted
// TargetIps are intentional.
import { App, CfnOutput, Stack } from "aws-cdk-lib";
import { SecurityGroup, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  CfnResolverEndpoint,
  CfnResolverRule,
  CfnResolverRuleAssociation,
} from "aws-cdk-lib/aws-route53resolver";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegResolverRich");

const vpc = new Vpc(stack, "HuntVpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [
    { name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});

const sg = new SecurityGroup(stack, "HuntResolverSg", {
  vpc,
  description: "cdkrd hunt resolver endpoint",
  allowAllOutbound: true,
});

const endpoint = new CfnResolverEndpoint(stack, "HuntOutboundEndpoint", {
  name: "cdkrd-hunt-outbound",
  direction: "OUTBOUND",
  securityGroupIds: [sg.securityGroupId],
  ipAddresses: vpc.isolatedSubnets.map((s) => ({ subnetId: s.subnetId })),
  protocols: ["Do53"],
  resolverEndpointType: "IPV4",
  tags: [{ key: "Name", value: "cdkrd-hunt-outbound" }],
});

const rule = new CfnResolverRule(stack, "HuntForwardRule", {
  name: "cdkrd-hunt-forward",
  ruleType: "FORWARD",
  domainName: "cdkrd-hunt.internal",
  resolverEndpointId: endpoint.attrResolverEndpointId,
  targetIps: [
    { ip: "10.0.0.54", port: "53" },
    { ip: "10.0.0.53", port: "53" },
  ],
  tags: [{ key: "Name", value: "cdkrd-hunt-forward" }],
});

new CfnResolverRuleAssociation(stack, "HuntRuleAssoc", {
  name: "cdkrd-hunt-assoc",
  resolverRuleId: rule.attrResolverRuleId,
  vpcId: vpc.vpcId,
});

new CfnOutput(stack, "ResolverRuleId", { value: rule.attrResolverRuleId });

app.synth();
