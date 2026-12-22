import { App, Stack, NestedStack } from "aws-cdk-lib";
import { Topic } from "aws-cdk-lib/aws-sns";

const app = new App();
const parent = new Stack(app, "CdkRealDriftIntegNested");
new Topic(parent, "ParentTopic");
const child = new NestedStack(parent, "ChildNested");
new Topic(child, "ChildTopic");
app.synth();
