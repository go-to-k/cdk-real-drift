import { App, Stack } from "aws-cdk-lib";
import { CfnStorageLens } from "aws-cdk-lib/aws-s3";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegS3StorageLensRich");

new CfnStorageLens(stack, "Lens", {
  storageLensConfiguration: {
    id: "cdkrd-storagelens-rich",
    isEnabled: true,
    accountLevel: {
      bucketLevel: {
        activityMetrics: { isEnabled: true },
      },
      activityMetrics: { isEnabled: true },
    },
  },
});

app.synth();
