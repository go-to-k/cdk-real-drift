import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnAccessKey, CfnUser } from "aws-cdk-lib/aws-iam";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const stack = new Stack(app, "CdkRealDriftIntegIamAccessKeyMin");

const user = new CfnUser(stack, "HuntUser", {
  userName: "cdkrd-hunt-accesskey-user",
});

new CfnAccessKey(stack, "HuntAccessKey", {
  userName: user.ref,
});
