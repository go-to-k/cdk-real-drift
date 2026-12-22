import { App, Duration, Stack, Tags } from "aws-cdk-lib";
import { Alarm, ComparisonOperator, Metric } from "aws-cdk-lib/aws-cloudwatch";
import { Topic } from "aws-cdk-lib/aws-sns";
import { SqsSubscription } from "aws-cdk-lib/aws-sns-subscriptions";
import { Queue } from "aws-cdk-lib/aws-sqs";
import { StringParameter } from "aws-cdk-lib/aws-ssm";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");

const producer = new Stack(app, "CdkrdHuntXstkProd");
const topic = new Topic(producer, "Topic");
const producerQueue = new Queue(producer, "ProdQueue", {
  visibilityTimeout: Duration.seconds(45),
});

const consumer = new Stack(app, "CdkrdHuntXstkCons");
const consumerQueue = new Queue(consumer, "ConsQueue", {
  visibilityTimeout: Duration.seconds(45),
});

topic.addSubscription(new SqsSubscription(consumerQueue));

new Alarm(consumer, "ProdQueueDepthAlarm", {
  metric: new Metric({
    namespace: "AWS/SQS",
    metricName: "ApproximateNumberOfMessagesVisible",
    dimensionsMap: { QueueName: producerQueue.queueName },
    period: Duration.minutes(5),
  }),
  threshold: 100,
  evaluationPeriods: 3,
  comparisonOperator: ComparisonOperator.GREATER_THAN_OR_EQUAL_TO_THRESHOLD,
});

new StringParameter(consumer, "TopicArnParam", {
  parameterName: "/cdkrd-hunt/xstack/topic-arn",
  stringValue: topic.topicArn,
});
