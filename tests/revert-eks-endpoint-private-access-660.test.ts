import { describe, expect, it } from 'vite-plus/test';
import { buildRevertPlan } from '../src/revert/plan.js';
import type { Finding } from '../src/types.js';

const undeclaredF = (over: Partial<Finding>): Finding => ({
  tier: 'undeclared',
  unrecorded: true,
  logicalId: 'Cluster',
  physicalId: 'cdkrd660eks',
  resourceType: 'AWS::EKS::Cluster',
  path: 'ResourcesVpcConfig.EndpointPrivateAccess',
  ...over,
});

describe('#660 EKS endpoint revert converges (nested set-default, not remove)', () => {
  it('an out-of-band undeclared EndpointPrivateAccess=true reverts as set-default `false`, NOT a remove', () => {
    const f = undeclaredF({ path: 'ResourcesVpcConfig.EndpointPrivateAccess', actual: true });
    const plan = buildRevertPlan([f], undefined, { removeUnrecorded: true });
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]!.ops[0]).toMatchObject({
      op: 'add',
      path: '/ResourcesVpcConfig/EndpointPrivateAccess',
      value: false,
    });
  });

  it('the paired EndpointPublicAccess=false reverts as set-default `true` (patch then carries both flags)', () => {
    const f = undeclaredF({ path: 'ResourcesVpcConfig.EndpointPublicAccess', actual: false });
    const plan = buildRevertPlan([f], undefined, { removeUnrecorded: true });
    expect(plan.items[0]!.ops[0]).toMatchObject({
      op: 'add',
      path: '/ResourcesVpcConfig/EndpointPublicAccess',
      value: true,
    });
  });
});
