import { App, Stack } from "aws-cdk-lib";
import { Accelerator, Listener } from "aws-cdk-lib/aws-globalaccelerator";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlobalAccelPortRangeReorder");

const accel = new Accelerator(stack, "Accel", {
  acceleratorName: "cdkrd-portrange-reorder",
});

new Listener(stack, "Listener", {
  accelerator: accel,
  // Keep port ranges non-sorted: reveals a sort-on-read reorder.
  portRanges: [
    { fromPort: 443, toPort: 443 },
    { fromPort: 80, toPort: 80 },
    { fromPort: 8080, toPort: 8090 },
  ],
});

app.synth();
