import { App, Stack } from "aws-cdk-lib";
import { EventBus, Rule } from "aws-cdk-lib/aws-events";

const app = new App();
const stack = new Stack(app, "CdkrdIntegEventBusAdded");

const bus = new EventBus(stack, "Bus");

new Rule(stack, "DeclaredRule", {
  eventBus: bus,
  eventPattern: { source: ["cdkrd.integ.declared"] },
});

app.synth();
