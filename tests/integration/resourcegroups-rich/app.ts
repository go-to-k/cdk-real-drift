import { App, Stack } from "aws-cdk-lib";
import { CfnGroup } from "aws-cdk-lib/aws-resourcegroups";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegResourceGroupsRich");

new CfnGroup(stack, "Group", {
  name: "cdkrd-integ-group",
  description: "cdkrd resource group probe",
  resourceQuery: {
    type: "TAG_FILTERS_1_0",
    query: {
      resourceTypeFilters: ["AWS::AllSupported"],
      tagFilters: [
        { key: "env", values: ["prod", "staging"] },
        { key: "team", values: ["platform"] },
      ],
    },
  },
});

app.synth();
