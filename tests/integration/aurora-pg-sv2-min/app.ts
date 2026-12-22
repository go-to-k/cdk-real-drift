import { App, RemovalPolicy, SecretValue, Stack, Tags } from "aws-cdk-lib";
import { InstanceType, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  AuroraPostgresEngineVersion,
  ClusterInstance,
  Credentials,
  DatabaseCluster,
  DatabaseClusterEngine,
} from "aws-cdk-lib/aws-rds";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0714AuroraPgSv2");

const vpc = new Vpc(stack, "HuntVpc", {
  maxAzs: 2,
  natGateways: 0,
});

new DatabaseCluster(stack, "HuntAuroraPgSv2", {
  engine: DatabaseClusterEngine.auroraPostgres({ version: AuroraPostgresEngineVersion.VER_16_4 }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  credentials: Credentials.fromPassword("huntadmin", SecretValue.unsafePlainText("CdkrdHuntPassw0rd1")),
  serverlessV2MinCapacity: 0.5,
  serverlessV2MaxCapacity: 1,
  writer: ClusterInstance.serverlessV2("writer"),
  removalPolicy: RemovalPolicy.DESTROY,
});
