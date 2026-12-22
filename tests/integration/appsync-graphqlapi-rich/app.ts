// Field logging stays off: AppSync would create a log group outside the stack that the sweep
// misses.
import { fileURLToPath } from "node:url";
import { App, Duration, Expiration, Stack } from "aws-cdk-lib";
import {
  AuthorizationType,
  Definition,
  GraphqlApi,
} from "aws-cdk-lib/aws-appsync";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegAppsyncGraphqlapiRich");

const schemaPath = fileURLToPath(new URL("./schema.graphql", import.meta.url));

new GraphqlApi(stack, "Api", {
  name: "cdkrd-appsync-rich",
  definition: Definition.fromFile(schemaPath),
  xrayEnabled: true,
  authorizationConfig: {
    defaultAuthorization: {
      authorizationType: AuthorizationType.API_KEY,
      apiKeyConfig: {
        name: "cdkrd-default-key",
        expires: Expiration.after(Duration.days(30)),
      },
    },
    additionalAuthorizationModes: [
      { authorizationType: AuthorizationType.IAM },
    ],
  },
});

app.synth();
