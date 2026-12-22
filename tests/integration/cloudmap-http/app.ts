import { App, Stack } from "aws-cdk-lib";
import { CfnHttpNamespace, CfnService } from "aws-cdk-lib/aws-servicediscovery";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCloudmapHttp");

const ns = new CfnHttpNamespace(stack, "Namespace", {
  name: "cdkrd-cloudmap-http",
  description: "cdkrd cloud map http namespace",
});

new CfnService(stack, "Service", {
  name: "cdkrd-cloudmap-service",
  namespaceId: ns.attrId,
  description: "cdkrd cloud map http service",
  type: "HTTP",
});

app.synth();
