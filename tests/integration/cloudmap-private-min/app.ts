import { App, Duration, Stack, Tags } from "aws-cdk-lib";
import { CfnVPC, Vpc } from "aws-cdk-lib/aws-ec2";
import { DnsRecordType, PrivateDnsNamespace } from "aws-cdk-lib/aws-servicediscovery";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHuntCmapPriv0713");

const vpc = new CfnVPC(stack, "Vpc", { cidrBlock: "10.43.0.0/16" });
const vpcRef = Vpc.fromVpcAttributes(stack, "VpcRef", {
  vpcId: vpc.ref,
  availabilityZones: ["dummy"], // unused by the namespace; required by the importer
});

const ns = new PrivateDnsNamespace(stack, "Ns", {
  name: "cdkrd-hunt-priv.internal",
  vpc: vpcRef,
});

ns.createService("Svc", {
  name: "hunt-svc",
  dnsRecordType: DnsRecordType.A,
  dnsTtl: Duration.seconds(60),
});

app.synth();
