// Discovery shim only: the real template.yaml is deployed with `aws cloudformation deploy`.
import { App, Stack, Tags } from "aws-cdk-lib";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
new Stack(app, "CdkrdHuntNotation0712c");
app.synth();
