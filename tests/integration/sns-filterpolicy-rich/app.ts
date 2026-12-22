import { App, Stack } from "aws-cdk-lib";
import { SubscriptionFilter, Topic } from "aws-cdk-lib/aws-sns";
import { SqsSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSnsFilterpolicyRich");

const topic = new Topic(stack, "Topic");
const queue = new Queue(stack, "Queue");

topic.addSubscription(
  new SqsSubscription(queue, {
    rawMessageDelivery: true,
    filterPolicy: {
      // Value-lists are deliberately non-sorted.
      tier: SubscriptionFilter.stringFilter({ allowlist: ["gold", "bronze", "silver"] }),
      region: SubscriptionFilter.stringFilter({
        allowlist: ["us-west-2", "eu-west-1", "ap-south-1"],
      }),
    },
  }),
);

app.synth();
