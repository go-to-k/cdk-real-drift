// No PublicAccessBlockConfiguration on purpose: the observed AWS default is under test.
import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdVerify1637PabVanish");

new Bucket(stack, "Bucket", { removalPolicy: RemovalPolicy.DESTROY });
