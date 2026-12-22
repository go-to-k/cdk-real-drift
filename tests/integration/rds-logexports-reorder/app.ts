import { App, Duration, RemovalPolicy, Stack } from "aws-cdk-lib";
import { InstanceClass, InstanceSize, InstanceType, SubnetType, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  Credentials,
  DatabaseInstance,
  DatabaseInstanceEngine,
  MysqlEngineVersion,
} from "aws-cdk-lib/aws-rds";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRdsLogexportsReorder");

const vpc = new Vpc(stack, "Vpc", {
  maxAzs: 2,
  natGateways: 0,
  subnetConfiguration: [
    { name: "isolated", subnetType: SubnetType.PRIVATE_ISOLATED, cidrMask: 24 },
  ],
});

new DatabaseInstance(stack, "Db", {
  engine: DatabaseInstanceEngine.mysql({
    version: MysqlEngineVersion.VER_8_0,
  }),
  vpc,
  vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED },
  instanceType: InstanceType.of(InstanceClass.T3, InstanceSize.MICRO),
  credentials: Credentials.fromGeneratedSecret("cdkrdadmin"),
  allocatedStorage: 20,
  multiAz: false,
  backupRetention: Duration.days(0),
  deleteAutomatedBackups: true,
  deletionProtection: false,
  removalPolicy: RemovalPolicy.DESTROY,
  // Deliberately non-sorted to expose a set-reorder false positive.
  cloudwatchLogsExports: ["slowquery", "general", "error"],
});

app.synth();
