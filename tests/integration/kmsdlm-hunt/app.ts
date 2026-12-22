// Separate stacks so a DLM create failure cannot roll back the KMS probe.
import { App, Stack, Tags } from "aws-cdk-lib";
import { CfnLifecyclePolicy } from "aws-cdk-lib/aws-dlm";
import { ManagedPolicy, Role, ServicePrincipal } from "aws-cdk-lib/aws-iam";
import { CfnKey } from "aws-cdk-lib/aws-kms";

const app = new App();
Tags.of(app).add("cdkrd:ephemeral", "1");
const rev = app.node.tryGetContext("rev");
if (rev) Tags.of(app).add("cdkrd:rev", String(rev));

const a = new Stack(app, "CdkrdHunt0717KmsA");

new CfnKey(a, "RsaSignKey", {
  keySpec: "RSA_2048",
  keyUsage: "SIGN_VERIFY",
});
new CfnKey(a, "EccSignKey", {
  keySpec: "ECC_NIST_P256",
  keyUsage: "SIGN_VERIFY",
});
new CfnKey(a, "HmacKey", {
  keySpec: "HMAC_256",
  keyUsage: "GENERATE_VERIFY_MAC",
});
new CfnKey(a, "NakedKey", {});

const b = new Stack(app, "CdkrdHunt0717DlmB");

const dlmRole = new Role(b, "DlmRole", {
  assumedBy: new ServicePrincipal("dlm.amazonaws.com"),
  managedPolicies: [
    ManagedPolicy.fromAwsManagedPolicyName(
      "service-role/AWSDataLifecycleManagerServiceRole"
    ),
  ],
});

new CfnLifecyclePolicy(b, "CustomPolicy", {
  description: "cdkrd hunt 0717 custom snapshot policy",
  executionRoleArn: dlmRole.roleArn,
  state: "ENABLED",
  policyDetails: {
    policyType: "EBS_SNAPSHOT_MANAGEMENT",
    resourceTypes: ["VOLUME"],
    targetTags: [{ key: "cdkrd-hunt", value: "0717" }],
    schedules: [
      {
        name: "cdkrd-hunt-daily",
        createRule: { interval: 12, intervalUnit: "HOURS" },
        retainRule: { count: 1 },
      },
    ],
  },
});

// DLM requires Description and State for default policies too;
// RetainInterval/CopyTags/ExtendDeletion stay undeclared on purpose.
new CfnLifecyclePolicy(b, "DefaultPolicy", {
  defaultPolicy: "VOLUME",
  description: "cdkrd hunt 0717 default policy shorthand",
  state: "ENABLED",
  executionRoleArn: dlmRole.roleArn,
  createInterval: 1,
});

// No shorthand key on purpose: probes a default policy that declares none, which the reader must
// still project as shorthand.
new CfnLifecyclePolicy(b, "DefaultPolicyInstance", {
  defaultPolicy: "INSTANCE",
  description: "cdkrd hunt 0717b default policy instance barest",
  state: "ENABLED",
  executionRoleArn: dlmRole.roleArn,
});
