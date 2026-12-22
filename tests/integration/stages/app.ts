import { App, Stack, Stage } from "aws-cdk-lib";
import { Topic } from "aws-cdk-lib/aws-sns";

const app = new App();

const top = new Stack(app, "TopStack");
new Topic(top, "TopTopic");

const stage = new Stage(app, "ProdStage");
const staged = new Stack(stage, "ApiStack");
new Topic(staged, "ApiTopic");

app.synth();
