// SNS Subscribe is idempotent per endpoint, so each out-of-band subscription needs its own queue.
import { App, Stack } from "aws-cdk-lib";
import { Topic } from "aws-cdk-lib/aws-sns";
import { SqsSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
const stack = new Stack(app, "CdkrdIntegSnsAdded");

const topic = new Topic(stack, "Topic");
const queue = new Queue(stack, "Queue");
topic.addSubscription(new SqsSubscription(queue));
new Queue(stack, "QueueRecord");
new Queue(stack, "QueueRevert");

app.synth();
