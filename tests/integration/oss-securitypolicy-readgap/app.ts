import { App, Stack } from "aws-cdk-lib";
import { CfnSecurityPolicy } from "aws-cdk-lib/aws-opensearchserverless";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegOssSecurityPolicyReadGap");

new CfnSecurityPolicy(stack, "EncryptionPolicy", {
  name: "cdkrd-readgap-enc",
  type: "encryption",
  description: "cdkrd oss security-policy read-gap test",
  policy: JSON.stringify({
    Rules: [{ ResourceType: "collection", Resource: ["collection/cdkrd-readgap-*"] }],
    AWSOwnedKey: true,
  }),
});

app.synth();
