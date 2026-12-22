import { describe, expect, it } from 'vite-plus/test';
import type { Desired } from '../src/desired/template-adapter.js';
import { CHILD_ENUMERATORS, isServiceManagedVpcEndpoint } from '../src/read/child-enumerators.js';
import type { DesiredResource } from '../src/types.js';

describe('#1547 service-managed VPC endpoint marker', () => {
  it('recognizes the MSK Serverless managed endpoint by its AWSMSKManaged tag', () => {
    expect(
      isServiceManagedVpcEndpoint({
        VpcEndpointId: 'vpce-0123456789abcdef0',
        ServiceName: 'com.amazonaws.vpce.us-east-1.vpce-svc-05c7aba739c5543b1',
        Tags: [
          { Key: 'ClusterArn', Value: 'arn:aws:kafka:us-east-1:111111111111:cluster/x/y' },
          { Key: 'AWSMSKManaged', Value: 'true' },
        ],
      })
    ).toBe(true);
  });

  it('a user-created endpoint (no marker tag) is NOT service-managed', () => {
    expect(
      isServiceManagedVpcEndpoint({
        VpcEndpointId: 'vpce-0123456789abcdef1',
        ServiceName: 'com.amazonaws.us-east-1.s3',
        Tags: [{ Key: 'Name', Value: 'my-endpoint' }],
      })
    ).toBe(false);
    expect(isServiceManagedVpcEndpoint({ VpcEndpointId: 'vpce-0123456789abcdef2' })).toBe(false);
  });
});

describe('#1548 gateway listener rules scan', () => {
  it('returns no children for a gwy listener WITHOUT calling DescribeRules', async () => {
    const parent: DesiredResource = {
      logicalId: 'HuntGwlbListener',
      resourceType: 'AWS::ElasticLoadBalancingV2::Listener',
      physicalId:
        'arn:aws:elasticloadbalancing:us-east-1:111111111111:listener/gwy/CdkrdH-HuntG-x/60097202e3984d48/98adddd1af01305a',
      declared: {},
    };
    const desired = { resources: [parent] } as unknown as Desired;
    // Deliberately no SDK mock: a DescribeRules call would reject, so this await checks the early
    // return.
    const added = await CHILD_ENUMERATORS['AWS::ElasticLoadBalancingV2::Listener']!({
      parent,
      desired,
      region: 'us-east-1',
    });
    expect(added).toEqual([]);
  });
});
