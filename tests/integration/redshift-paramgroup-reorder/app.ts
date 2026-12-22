import { App, Stack } from "aws-cdk-lib";
import { CfnClusterParameterGroup } from "aws-cdk-lib/aws-redshift";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegRedshiftParamGroupReorder");

new CfnClusterParameterGroup(stack, "ParamGroup", {
  description: "cdkrd redshift param-group reorder test",
  parameterGroupFamily: "redshift-1.0",
  // Deliberately non-alphabetical to reveal a sort-by-ParameterName reorder.
  parameters: [
    { parameterName: "require_ssl", parameterValue: "true" },
    { parameterName: "enable_user_activity_logging", parameterValue: "true" },
    { parameterName: "max_concurrency_scaling_clusters", parameterValue: "1" },
  ],
});

app.synth();
