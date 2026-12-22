// verify.sh creates the recorder and channel via SDK: CFn-native creation can deadlock.
import { App, Stack } from "aws-cdk-lib";
import {
  ManagedRule,
  ManagedRuleIdentifiers,
  MaximumExecutionFrequency,
} from "aws-cdk-lib/aws-config";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegConfigRule");

new ManagedRule(stack, "Rule", {
  configRuleName: "cdkrd-access-keys-rotated",
  identifier: ManagedRuleIdentifiers.ACCESS_KEYS_ROTATED,
  inputParameters: { maxAccessKeyAge: 90 },
  maximumExecutionFrequency: MaximumExecutionFrequency.TWENTY_FOUR_HOURS,
});

app.synth();
