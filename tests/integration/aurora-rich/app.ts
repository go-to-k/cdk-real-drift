import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { InstanceClass, InstanceSize, InstanceType, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  AuroraMysqlEngineVersion,
  ClusterInstance,
  DatabaseClusterEngine,
  DatabaseCluster,
  ParameterGroup,
} from "aws-cdk-lib/aws-rds";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAuroraRich");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [{ name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 }],
});

// Version pinned via `of()`: the named CDK enum const was not available in-region.
const engine = DatabaseClusterEngine.auroraMysql({
  version: AuroraMysqlEngineVersion.of("8.0.mysql_aurora.3.10.4", "8.0"),
});

const clusterPg = new ParameterGroup(stack, "ClusterPg", {
  engine,
  // "ON" on purpose: RDS reads it back as "1", and verify.sh asserts that is not drift.
  parameters: { character_set_server: "utf8mb4", slow_query_log: "ON" },
});
const instancePg = new ParameterGroup(stack, "InstancePg", {
  engine,
  parameters: { general_log: "1" },
});
const instanceType = InstanceType.of(InstanceClass.T3, InstanceSize.MEDIUM);

new DatabaseCluster(stack, "Cluster", {
  engine,
  writer: ClusterInstance.provisioned("writer", { instanceType, parameterGroup: instancePg }),
  readers: [ClusterInstance.provisioned("reader", { instanceType, parameterGroup: instancePg })],
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  parameterGroup: clusterPg,
  backup: { retention: Duration.days(3) },
  removalPolicy: RemovalPolicy.DESTROY,
});

app.synth();
