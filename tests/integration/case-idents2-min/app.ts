// Mixed case is a deliberate echo probe; CFn rejects it for ElastiCache UserId and MemoryDB names.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnJobDefinition } from "aws-cdk-lib/aws-batch";
import { CfnClusterParameterGroup } from "aws-cdk-lib/aws-redshift";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkrdHunt0713CaseIdents2");

new CfnClusterParameterGroup(stack, "HuntRsCpg", {
  parameterGroupName: "CdkrdHunt-RsCpg",
  parameterGroupFamily: "redshift-1.0",
  description: "cdkrd hunt mixed-case redshift cluster parameter group",
});

new CfnJobDefinition(stack, "HuntJobDef", {
  type: "Container",
  jobDefinitionName: "CdkrdHunt-JobDef",
  containerProperties: {
    image: "public.ecr.aws/amazonlinux/amazonlinux:2023",
    vcpus: 1,
    memory: 2048,
    command: ["true"],
  },
});
