import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { OriginAccessIdentity } from "aws-cdk-lib/aws-cloudfront";
import { BlockPublicAccess, Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkrdIntegCloudfrontOai");

const assets = new Bucket(stack, "Assets", {
  removalPolicy: RemovalPolicy.DESTROY,
  blockPublicAccess: BlockPublicAccess.BLOCK_ALL,
});

const oai = new OriginAccessIdentity(stack, "Oai", {
  comment: "cdkrd oai fixture",
});

assets.grantRead(oai);

app.synth();
