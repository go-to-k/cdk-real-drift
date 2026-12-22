// ParamIT's small value makes AWS resolve Intelligent-Tiering to Standard; that must not be
// flagged.
import { App, Stack, type StackProps } from 'aws-cdk-lib';
import { ParameterTier, StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';

class SsmTierStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    new StringParameter(this, 'ParamStd', {
      parameterName: '/cdkrd-integ/ssm-tier/std',
      stringValue: 'hello',
      tier: ParameterTier.STANDARD,
    });

    new StringParameter(this, 'ParamIT', {
      parameterName: '/cdkrd-integ/ssm-tier/it',
      stringValue: 'hello',
      tier: ParameterTier.INTELLIGENT_TIERING,
    });
  }
}

const app = new App();
new SsmTierStack(app, 'CdkRealDriftIntegSsmTierReadgap', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
