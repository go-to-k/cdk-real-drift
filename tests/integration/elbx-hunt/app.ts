import { App, Stack, Tags } from "aws-cdk-lib";
import {
  CfnNatGateway,
  CfnNetworkAcl,
  CfnSubnetNetworkAclAssociation,
  CfnVPCEndpointConnectionNotification,
  CfnVPCEndpointService,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";
import {
  CfnLoadBalancer,
  CfnTargetGroup,
  CfnTrustStore,
  CfnTrustStoreRevocation,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { CfnTopic } from "aws-cdk-lib/aws-sns";

const tsBucket = process.env.CDKRD_HUNT_TSX_BUCKET;
if (!tsBucket) throw new Error("CDKRD_HUNT_TSX_BUCKET must be set (see verify.sh)");

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0809ElbX");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  restrictDefaultSecurityGroup: false,
  subnetConfiguration: [{ name: "public", subnetType: SubnetType.PUBLIC }],
});
const [subnetA, subnetB] = vpc.publicSubnets;

new CfnLoadBalancer(stack, "Gwlb", {
  name: "cdkrd-hunt-0809-gwlb",
  type: "gateway",
  subnets: [subnetA.subnetId],
});

const nlb = new CfnLoadBalancer(stack, "Nlb", {
  name: "cdkrd-hunt-0809-nlb",
  type: "network",
  scheme: "internal",
  subnets: [subnetA.subnetId],
});

new CfnTargetGroup(stack, "TuInstTg", {
  name: "cdkrd-hunt-0809-tu-inst",
  protocol: "TCP_UDP",
  port: 53,
  vpcId: vpc.vpcId,
  targetType: "instance",
});
new CfnTargetGroup(stack, "TuIpTg", {
  name: "cdkrd-hunt-0809-tu-ip",
  protocol: "TCP_UDP",
  port: 53,
  vpcId: vpc.vpcId,
  targetType: "ip",
});

new CfnNatGateway(stack, "PrivNat", {
  subnetId: subnetA.subnetId,
  connectivityType: "private",
});

const nacl = new CfnNetworkAcl(stack, "Nacl", { vpcId: vpc.vpcId });
new CfnSubnetNetworkAclAssociation(stack, "NaclAssoc", {
  networkAclId: nacl.ref,
  subnetId: subnetB.subnetId,
});

const vpces = new CfnVPCEndpointService(stack, "Vpces", {
  networkLoadBalancerArns: [nlb.ref],
  acceptanceRequired: false,
});
const ntopic = new CfnTopic(stack, "NotifTopic", {
  topicName: "cdkrd-hunt-0809-vpces-notif",
});
// Keep ConnectionEvents unsorted: set-reorder probe.
new CfnVPCEndpointConnectionNotification(stack, "VpcesNotif", {
  serviceId: vpces.ref,
  connectionNotificationArn: ntopic.ref,
  connectionEvents: ["Reject", "Accept", "Delete", "Connect"],
});

const ts = new CfnTrustStore(stack, "TrustStore", {
  name: "cdkrd-hunt-0809-ts",
  caCertificatesBundleS3Bucket: tsBucket,
  caCertificatesBundleS3Key: "ca-bundle.pem",
});
new CfnTrustStoreRevocation(stack, "TsRevocation", {
  trustStoreArn: ts.attrTrustStoreArn,
  revocationContents: [{ s3Bucket: tsBucket, s3Key: "crl.pem" }],
});

app.synth();
