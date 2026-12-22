import { App, Duration, Stack, Tags } from "aws-cdk-lib";
import { DnsRecordType, PublicDnsNamespace } from "aws-cdk-lib/aws-servicediscovery";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0713CloudmapPub");

const ns = new PublicDnsNamespace(stack, "HuntPublicNs", {
  name: "cdkrd-hunt-x9z7q.com",
});

ns.createService("HuntService", {
  name: "hunt-svc",
  dnsRecordType: DnsRecordType.A,
  dnsTtl: Duration.seconds(60),
});
