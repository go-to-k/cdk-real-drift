import { App, RemovalPolicy, Stack, Tags } from "aws-cdk-lib";
import { CfnScalableTarget } from "aws-cdk-lib/aws-applicationautoscaling";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnSubscription, Topic } from "aws-cdk-lib/aws-sns";
import { Queue } from "aws-cdk-lib/aws-sqs";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0713FormatProbes");

const topic = new Topic(stack, "HuntTopic");
const subQueue = new Queue(stack, "HuntSubQueue", {
  removalPolicy: RemovalPolicy.DESTROY,
});
new CfnSubscription(stack, "HuntRawSub", {
  topicArn: topic.topicArn,
  protocol: "sqs",
  endpoint: subQueue.queueArn,
  filterPolicy: {
    eventType: ["order_placed", "order_cancelled"],
    priceUsd: [{ numeric: [">=", 100] }],
    store: ["example_corp"],
  },
});

const table = new Table(stack, "HuntTable", {
  partitionKey: { name: "pk", type: AttributeType.STRING },
  billingMode: BillingMode.PROVISIONED,
  removalPolicy: RemovalPolicy.DESTROY,
});

const scalingRole = new Role(stack, "HuntScalingRole", {
  assumedBy: new ServicePrincipal("application-autoscaling.amazonaws.com"),
});

new CfnScalableTarget(stack, "HuntScalableTarget", {
  serviceNamespace: "dynamodb",
  resourceId: `table/${table.tableName}`,
  scalableDimension: "dynamodb:table:ReadCapacityUnits",
  minCapacity: 1,
  maxCapacity: 3,
  roleArn: scalingRole.roleArn,
  scheduledActions: [
    {
      scheduledActionName: "cdkrd-hunt-sched",
      schedule: "rate(60 minutes)",
      scalableTargetAction: { minCapacity: 1, maxCapacity: 3 },
    },
  ],
});

new Queue(stack, "HuntBareQueue", {
  queueName: "cdkrd-hunt-bare-queue",
  removalPolicy: RemovalPolicy.DESTROY,
});
