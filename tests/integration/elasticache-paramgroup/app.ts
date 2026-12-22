import { App, Stack } from "aws-cdk-lib";
import { CfnParameterGroup } from "aws-cdk-lib/aws-elasticache";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegElasticacheParamGroup");

new CfnParameterGroup(stack, "Pg", {
  cacheParameterGroupFamily: "redis7",
  description: "cdkrd integ redis7 parameter group",
  properties: {
    "maxmemory-policy": "allkeys-lru",
    timeout: "300",
  },
});

app.synth();
