import { App, Stack } from "aws-cdk-lib";
import {
  CfnUserPool,
  CfnUserPoolClient,
  CfnUserPoolDomain,
  CfnUserPoolRiskConfigurationAttachment,
  CfnUserPoolUICustomizationAttachment,
} from "aws-cdk-lib/aws-cognito";

const app = new App();
const stack = new Stack(app, "CdkRealDriftIntegCognitoAttachmentReadgap");

// PLUS tier enables threat protection, required by RiskConfigurationAttachment.
const pool = new CfnUserPool(stack, "Pool", {
  userPoolName: "cdkrd-attach-pool",
  userPoolTier: "PLUS",
  userPoolAddOns: { advancedSecurityMode: "AUDIT" },
});

const client = new CfnUserPoolClient(stack, "Client", {
  userPoolId: pool.ref,
  clientName: "cdkrd-attach-client",
  generateSecret: false,
  explicitAuthFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
});

// UICustomizationAttachment requires an existing hosted-UI domain on the pool.
const domain = new CfnUserPoolDomain(stack, "Domain", {
  userPoolId: pool.ref,
  domain: "cdkrd-attach-x7q2z9",
});

new CfnUserPoolRiskConfigurationAttachment(stack, "RiskConfig", {
  userPoolId: pool.ref,
  clientId: client.ref,
  compromisedCredentialsRiskConfiguration: {
    actions: { eventAction: "BLOCK" },
  },
  accountTakeoverRiskConfiguration: {
    actions: {
      lowAction: { eventAction: "NO_ACTION", notify: false },
      mediumAction: { eventAction: "NO_ACTION", notify: false },
      highAction: { eventAction: "NO_ACTION", notify: false },
    },
  },
});

const ui = new CfnUserPoolUICustomizationAttachment(stack, "UICustomization", {
  userPoolId: pool.ref,
  clientId: client.ref,
  css: ".banner-customizable { background-color: #112233; }",
});
ui.addDependency(domain);

app.synth();
