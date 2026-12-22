import { App, Stack } from "aws-cdk-lib";
import { Rule } from "aws-cdk-lib/aws-events";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEventbridgePatternRich");

new Rule(stack, "MatrixRule", {
  ruleName: "cdkrd-integ-pattern-rule",
  eventPattern: {
    // Keep these value lists non-alphabetical: set-reorder probe.
    source: ["aws.ecs", "aws.ec2", "aws.batch"],
    detailType: ["zeta-event", "alpha-event", "mike-event"],
    // Keep non-sorted: set-reorder probe for nested value lists.
    detail: {
      state: ["terminated", "running", "pending"],
    },
  },
});

app.synth();
