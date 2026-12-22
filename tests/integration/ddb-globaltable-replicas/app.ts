import { App, Stack, type StackProps } from 'aws-cdk-lib';
import { CfnGlobalTable } from 'aws-cdk-lib/aws-dynamodb';
import type { Construct } from 'constructs';

class DdbGlobalTableReplicasStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);

    new CfnGlobalTable(this, 'GT', {
      attributeDefinitions: [{ attributeName: 'pk', attributeType: 'S' }],
      keySchema: [{ attributeName: 'pk', keyType: 'HASH' }],
      billingMode: 'PAY_PER_REQUEST',
      streamSpecification: { streamViewType: 'NEW_AND_OLD_IMAGES' },
      // Keep non-sorted by Region (reorder probe); the home region us-east-1 must be listed.
      replicas: [{ region: 'us-west-2' }, { region: 'us-east-1' }],
    });
  }
}

const app = new App();
new DdbGlobalTableReplicasStack(app, 'CdkRealDriftIntegDdbGlobalTableReplicas', {
  env: { region: 'us-east-1' },
});
