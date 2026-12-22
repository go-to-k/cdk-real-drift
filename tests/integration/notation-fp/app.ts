import { App, CfnCondition, CfnMapping, Fn, Stack, Token } from "aws-cdk-lib";
import { CfnTopic } from "aws-cdk-lib/aws-sns";
import { CfnQueue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegNotationFp");

const cfg = new CfnMapping(stack, "Cfg", {
  mapping: {
    settings: { display: "cdkrd-notation", retention: "60.120.240" },
  },
});

const isUsEast = new CfnCondition(stack, "IsUsEast", {
  expression: Fn.conditionEquals(stack.region, "us-east-1"),
});

new CfnTopic(stack, "Topic", {
  displayName: cfg.findInMap("settings", "display"),
});

new CfnQueue(stack, "Queue", {
  delaySeconds: Fn.conditionIf(isUsEast.logicalId, 45, 15) as unknown as number,
  messageRetentionPeriod: Token.asNumber(Fn.select(1, Fn.split(".", cfg.findInMap("settings", "retention")))),
  tags: [
    {
      key: "name",
      value: Fn.sub("${prefix}-queue", { prefix: cfg.findInMap("settings", "display") }),
    },
  ],
});

app.synth();
