import { App, Stack } from "aws-cdk-lib";
import { CfnTopic, CfnSubscription } from "aws-cdk-lib/aws-sns";
import { CfnQueue, CfnQueuePolicy } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegSnsSubscriptionRich");

const topic = new CfnTopic(stack, "Topic", { topicName: "cdkrd-sub-topic" });
const queue = new CfnQueue(stack, "Queue", { queueName: "cdkrd-sub-queue" });
const dlq = new CfnQueue(stack, "Dlq", { queueName: "cdkrd-sub-dlq" });

new CfnQueuePolicy(stack, "QueuePolicy", {
  queues: [queue.ref],
  policyDocument: {
    Version: "2012-10-17",
    Statement: [
      {
        Effect: "Allow",
        Principal: { Service: "sns.amazonaws.com" },
        Action: "sqs:SendMessage",
        Resource: queue.attrArn,
        Condition: { ArnEquals: { "aws:SourceArn": topic.ref } },
      },
    ],
  },
});

new CfnSubscription(stack, "Subscription", {
  topicArn: topic.ref,
  protocol: "sqs",
  endpoint: queue.attrArn,
  rawMessageDelivery: true,
  filterPolicyScope: "MessageAttributes",
  // Declared as an object on purpose: it may read back as a JSON string.
  filterPolicy: {
    eventType: ["order_placed", "order_cancelled"],
    priority: [{ numeric: [">=", 5] }],
  },
  redrivePolicy: JSON.stringify({ deadLetterTargetArn: dlq.attrArn }),
});
