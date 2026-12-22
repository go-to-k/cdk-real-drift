import { App, Stack } from "aws-cdk-lib";
import {
  Code,
  Function as LambdaFunction,
  FunctionUrlAuthType,
  Runtime,
} from "aws-cdk-lib/aws-lambda";

const app = new App();
const stack = new Stack(app, "CdkrdIntegLambdaUrlAdded");

const mk = (id: string) =>
  new LambdaFunction(stack, id, {
    runtime: Runtime.NODEJS_20_X,
    handler: "index.handler",
    code: Code.fromInline("exports.handler = async () => {};"),
  });

const declared = mk("FnDeclared");
declared.addFunctionUrl({ authType: FunctionUrlAuthType.NONE });

mk("FnTarget");

app.synth();
