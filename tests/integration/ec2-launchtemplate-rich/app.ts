import { App, Stack } from "aws-cdk-lib";
import { CfnLaunchTemplate } from "aws-cdk-lib/aws-ec2";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegEc2LaunchTemplateRich");

new CfnLaunchTemplate(stack, "LaunchTemplate", {
  launchTemplateName: "cdkrd-integ-launchtemplate",
  launchTemplateData: {
    instanceType: "t3.micro",
    blockDeviceMappings: [
      {
        deviceName: "/dev/xvda",
        ebs: { volumeSize: 8, volumeType: "gp3", encrypted: true },
      },
      {
        deviceName: "/dev/xvdb",
        ebs: { volumeSize: 20, volumeType: "gp3", deleteOnTermination: true },
      },
    ],
    metadataOptions: {
      httpTokens: "required",
      httpPutResponseHopLimit: 2,
      httpEndpoint: "enabled",
    },
    monitoring: { enabled: true },
    creditSpecification: { cpuCredits: "standard" },
    tagSpecifications: [
      {
        resourceType: "instance",
        tags: [
          { key: "Name", value: "cdkrd-lt-instance" },
          { key: "Tier", value: "web" },
        ],
      },
    ],
  },
});

app.synth();
