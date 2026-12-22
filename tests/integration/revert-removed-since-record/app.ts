// The bucket stays empty so it needs no autoDeleteObjects, whose custom resource leaves an orphan
// log group.
import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRevertRemoved");

new Bucket(stack, "Data", { removalPolicy: RemovalPolicy.DESTROY });

app.synth();
