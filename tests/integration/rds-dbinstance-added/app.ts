import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import {
  InstanceClass,
  InstanceSize,
  InstanceType,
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
const stack = new Stack(app, "CdkrdIntegRdsDbInstanceAdded");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [
    { name: "iso", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});

new DatabaseCluster(stack, "Db", {
  engine: DatabaseClusterEngine.auroraMysql({
    // Use .of() with a version from describe-db-engine-versions: the CDK enum has gaps and region
    // availability varies.
    version: AuroraMysqlEngineVersion.of("8.0.mysql_aurora.3.10.4", "8.0"),
  }),
  writer: ClusterInstance.provisioned("writer", {
    instanceType: InstanceType.of(InstanceClass.BURSTABLE3, InstanceSize.MEDIUM),
  }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  removalPolicy: RemovalPolicy.DESTROY,
  deletionProtection: false,
});

app.synth();
