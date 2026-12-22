import { App, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import { CfnCluster } from "aws-cdk-lib/aws-msk";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegMskCluster");

// With 2 AZs, numberOfBrokerNodes must be a multiple of 2.
const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});
const clientSubnets = vpc.selectSubnets({ subnetType: SubnetType.PRIVATE_ISOLATED }).subnetIds;

// Use the exact canonical version string from list-kafka-versions so the declared kafkaVersion
// equals the live value.
new CfnCluster(stack, "Cluster", {
  clusterName: "cdkrd-fp-msk",
  kafkaVersion: "3.6.0",
  numberOfBrokerNodes: 2,
  brokerNodeGroupInfo: {
    instanceType: "kafka.t3.small",
    clientSubnets,
    storageInfo: { ebsStorageInfo: { volumeSize: 10 } },
  },
});

app.synth();
