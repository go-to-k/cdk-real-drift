import { App, Stack, type StackProps } from 'aws-cdk-lib';
import { StringParameter } from 'aws-cdk-lib/aws-ssm';
import type { Construct } from 'constructs';

class SsmParameterDescStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    new StringParameter(this, 'Param', {
      parameterName: '/cdkrd-integ/ssm-parameter-desc/value',
      stringValue: 'hello',
      description: 'declared description',
      allowedPattern: '^[a-z]+$',
    });
  }
}

const app = new App();
new SsmParameterDescStack(app, 'CdkRealDriftIntegSsmParameterDesc', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: process.env.CDK_DEFAULT_REGION,
  },
});
