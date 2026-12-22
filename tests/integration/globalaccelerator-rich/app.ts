import { App, Stack } from "aws-cdk-lib";
import {
  Accelerator,
  ClientAffinity,
  ConnectionProtocol,
} from "aws-cdk-lib/aws-globalaccelerator";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegGlobalAcceleratorRich");

const accel = new Accelerator(stack, "Accel", {
  acceleratorName: "cdkrd-accel",
  enabled: true,
});

const listener = accel.addListener("Listener", {
  portRanges: [
    { fromPort: 80, toPort: 80 },
    { fromPort: 443, toPort: 443 },
  ],
  protocol: ConnectionProtocol.TCP,
  clientAffinity: ClientAffinity.SOURCE_IP,
});

listener.addEndpointGroup("Group", {
  region: "us-east-1",
});

app.synth();
