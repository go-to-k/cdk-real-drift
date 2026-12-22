import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { EbsDeviceVolumeType } from "aws-cdk-lib/aws-ec2";
import { Domain, EngineVersion } from "aws-cdk-lib/aws-opensearchservice";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegOpensearchRich");

new Domain(stack, "Domain", {
  domainName: "cdkrd-opensearch-rich",
  version: EngineVersion.OPENSEARCH_2_13,
  removalPolicy: RemovalPolicy.DESTROY,
  capacity: {
    dataNodes: 1,
    dataNodeInstanceType: "t3.small.search",
    multiAzWithStandbyEnabled: false,
  },
  ebs: {
    volumeSize: 10,
    volumeType: EbsDeviceVolumeType.GP3,
  },
  zoneAwareness: { enabled: false },
  nodeToNodeEncryption: true,
  encryptionAtRest: { enabled: true },
  enforceHttps: true,
});

app.synth();
