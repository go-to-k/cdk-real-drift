// No IdentityPoolId/GuestRoleArn and CwLogEnabled off, so no identity pool or vended log group is
// orphaned.
import { App, Stack } from "aws-cdk-lib";
import { CfnAppMonitor } from "aws-cdk-lib/aws-rum";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRumRich");

new CfnAppMonitor(stack, "Monitor", {
  name: "cdkrd-rum-rich",
  domain: "example.com",
  cwLogEnabled: false,
  customEvents: { status: "ENABLED" },
  appMonitorConfiguration: {
    allowCookies: true,
    enableXRay: false,
    sessionSampleRate: 1,
    // Deliberately unsorted to expose set reordering.
    telemetries: ["performance", "errors", "http"],
    excludedPages: [
      "https://example.com/zeta",
      "https://example.com/alpha",
      "https://example.com/mike",
    ],
    includedPages: [
      "https://example.com/include-b",
      "https://example.com/include-a",
    ],
    favoritePages: ["/zeta", "/alpha", "/mike"],
    metricDestinations: [{ destination: "CloudWatch" }],
  },
});

app.synth();
