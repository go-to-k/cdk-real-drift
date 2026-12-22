import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  InstanceClass,
  InstanceSize,
  InstanceType,
  Peer,
  Port,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";
import {
  AuroraMysqlEngineVersion,
  ClusterInstance,
  DatabaseCluster,
  DatabaseClusterEngine,
} from "aws-cdk-lib/aws-rds";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAuroraSgSibling");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

const engine = DatabaseClusterEngine.auroraMysql({
  version: AuroraMysqlEngineVersion.of("8.0.mysql_aurora.3.10.4", "8.0"),
});

const cluster = new DatabaseCluster(stack, "Cluster", {
  engine,
  writer: ClusterInstance.provisioned("writer", {
    instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM),
  }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  removalPolicy: RemovalPolicy.DESTROY,
});

// The port must be the cluster's own endpoint token so CDK emits a standalone
// SecurityGroupIngress.
cluster.connections.allowFrom(
  Peer.ipv4("192.168.0.0/16"),
  Port.tcp(cluster.clusterEndpoint.port),
  "from 192.168.0.0/16"
);

app.synth();
