import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  AuroraMysqlEngineVersion,
  ClusterInstance,
  DatabaseCluster,
  DatabaseClusterEngine,
} from "aws-cdk-lib/aws-rds";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAuroraSv2");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

new DatabaseCluster(stack, "Cluster", {
  engine: DatabaseClusterEngine.auroraMysql({ version: AuroraMysqlEngineVersion.VER_3_08_0 }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  serverlessV2MinCapacity: 0.5,
  serverlessV2MaxCapacity: 2,
  writer: ClusterInstance.serverlessV2("writer"),
  readers: [ClusterInstance.serverlessV2("reader", { scaleWithWriter: true })],
  enableDataApi: true,
  cloudwatchLogsExports: ["audit", "error", "general", "slowquery"],
  backup: { retention: Duration.days(7) },
  removalPolicy: RemovalPolicy.DESTROY,
  deletionProtection: false,
});

app.synth();
