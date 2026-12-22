import { App, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnDeliveryStream } from "aws-cdk-lib/aws-kinesisfirehose";
import { Code, Function as LambdaFn, Runtime } from "aws-cdk-lib/aws-lambda";
import { Bucket } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegFirehoseProcessorsRich");

const bucket = new Bucket(stack, "Dest", {
  removalPolicy: RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

const role = new Role(stack, "Role", {
  assumedBy: new ServicePrincipal("firehose.amazonaws.com"),
});
bucket.grantReadWrite(role);

const transform = new LambdaFn(stack, "Transform", {
  runtime: Runtime.NODEJS_20_X,
  handler: "index.handler",
  code: Code.fromInline(
    "exports.handler = async (e) => ({ records: (e.records || []).map((r) => ({ recordId: r.recordId, result: 'Ok', data: r.data })) });"
  ),
});
transform.grantInvoke(role);

new CfnDeliveryStream(stack, "Stream", {
  deliveryStreamName: "cdkrd-firehose-processors-rich",
  deliveryStreamType: "DirectPut",
  extendedS3DestinationConfiguration: {
    bucketArn: bucket.bucketArn,
    roleArn: role.roleArn,
    bufferingHints: { intervalInSeconds: 300, sizeInMBs: 5 },
    compressionFormat: "GZIP",
    prefix: "data/",
    errorOutputPrefix: "errors/",
    processingConfiguration: {
      enabled: true,
      processors: [
        {
          type: "Lambda",
          // Keep Parameters in non-canonical order (LambdaArn last): reorder probe.
          parameters: [
            { parameterName: "RoleArn", parameterValue: role.roleArn },
            { parameterName: "BufferSizeInMBs", parameterValue: "1" },
            { parameterName: "BufferIntervalInSeconds", parameterValue: "61" },
            { parameterName: "LambdaArn", parameterValue: transform.functionArn },
          ],
        },
      ],
    },
  },
});

app.synth();
