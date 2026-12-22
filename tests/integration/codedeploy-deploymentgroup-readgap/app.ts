import { App, Duration, Stack } from "aws-cdk-lib";
import {
  CfnApplication,
  CfnDeploymentGroup,
} from "aws-cdk-lib/aws-codedeploy";
import { Alarm, Metric } from "aws-cdk-lib/aws-cloudwatch";
import {
  ManagedPolicy,
  Role,
  ServicePrincipal,
} from "aws-cdk-lib/aws-iam";
import { Topic } from "aws-cdk-lib/aws-sns";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCodeDeployDeploymentGroupReadgap");

const application = new CfnApplication(stack, "App", {
  computePlatform: "Server",
});

const serviceRole = new Role(stack, "ServiceRole", {
  assumedBy: new ServicePrincipal("codedeploy.amazonaws.com"),
  managedPolicies: [
    ManagedPolicy.fromAwsManagedPolicyName("service-role/AWSCodeDeployRole"),
  ],
});

const triggerTopic = new Topic(stack, "TriggerTopic");

const makeAlarm = (id: string, label: string) =>
  new Alarm(stack, id, {
    alarmName: `${label}-${stack.stackName}`,
    metric: new Metric({
      namespace: "CdkRealDrift/CodeDeploy",
      metricName: `${label}Metric`,
      period: Duration.minutes(5),
    }),
    threshold: 1,
    evaluationPeriods: 1,
  });

// Alarms are declared out of Name order on purpose (reorder probe).
const zetaAlarm = makeAlarm("ZetaAlarm", "zeta");
const alphaAlarm = makeAlarm("AlphaAlarm", "alpha");

new CfnDeploymentGroup(stack, "Group", {
  applicationName: application.ref,
  serviceRoleArn: serviceRole.roleArn,
  deploymentGroupName: "cdkrd-readgap-dg",
  deploymentConfigName: "CodeDeployDefault.OneAtATime",
  deploymentStyle: {
    deploymentType: "IN_PLACE",
    deploymentOption: "WITHOUT_TRAFFIC_CONTROL",
  },
  // Declared non-sorted on purpose (reorder probe).
  triggerConfigurations: [
    {
      triggerName: "deploy-events",
      triggerTargetArn: triggerTopic.topicArn,
      triggerEvents: [
        "DeploymentFailure",
        "DeploymentSuccess",
        "DeploymentStart",
      ],
    },
  ],
  // Declared non-sorted on purpose (reorder probe).
  autoRollbackConfiguration: {
    enabled: true,
    events: ["DEPLOYMENT_STOP_ON_ALARM", "DEPLOYMENT_FAILURE"],
  },
  alarmConfiguration: {
    enabled: true,
    alarms: [
      { name: zetaAlarm.alarmName },
      { name: alphaAlarm.alarmName },
    ],
  },
  ec2TagSet: {
    ec2TagSetList: [
      {
        ec2TagGroup: [
          { key: "App", value: "cdkrd", type: "KEY_AND_VALUE" },
          { key: "Tier", value: "web", type: "KEY_AND_VALUE" },
        ],
      },
    ],
  },
});

app.synth();
