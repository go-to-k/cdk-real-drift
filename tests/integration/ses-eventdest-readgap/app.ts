import { App, Stack } from "aws-cdk-lib";
import {
  CfnConfigurationSet,
  CfnConfigurationSetEventDestination,
} from "aws-cdk-lib/aws-ses";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSesEventDestReadGap");

const cs = new CfnConfigurationSet(stack, "ConfigSet", { name: "cdkrd-ses-reorder" });

new CfnConfigurationSetEventDestination(stack, "Dest", {
  configurationSetName: cs.ref,
  eventDestination: {
    name: "cdkrd-dest",
    enabled: true,
    // Deliberately non-alphabetical so a sort-on-read is revealed.
    matchingEventTypes: ["DELIVERY", "BOUNCE", "SEND", "COMPLAINT"],
    cloudWatchDestination: {
      dimensionConfigurations: [
        {
          dimensionName: "ses-source",
          dimensionValueSource: "messageTag",
          defaultDimensionValue: "none",
        },
      ],
    },
  },
});

app.synth();
