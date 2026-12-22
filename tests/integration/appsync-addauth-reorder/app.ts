import { App, Stack } from "aws-cdk-lib";
import { CfnGraphQLApi } from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAppsyncAddAuthReorder");

new CfnGraphQLApi(stack, "Api", {
  name: "cdkrd-addauth-reorder",
  authenticationType: "API_KEY",
  // Non-alphabetical on purpose, to reveal a sort-on-read.
  additionalAuthenticationProviders: [
    {
      authenticationType: "OPENID_CONNECT",
      openIdConnectConfig: { issuer: "https://accounts.google.com" },
    },
    { authenticationType: "AWS_IAM" },
  ],
});

app.synth();
