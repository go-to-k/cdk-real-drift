import { describe, expect, it } from 'vite-plus/test';
import { buildRevertPlan } from '../src/revert/plan.js';
import type { Finding } from '../src/types.js';

const CASES: { resourceType: string; flag: string }[] = [
  { resourceType: 'AWS::RDS::DBInstance', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::RDS::DBCluster', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::Neptune::DBInstance', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::ElastiCache::CacheCluster', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::ElastiCache::ReplicationGroup', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::MemoryDB::Cluster', flag: 'AutoMinorVersionUpgrade' },
  { resourceType: 'AWS::Redshift::Cluster', flag: 'AllowVersionUpgrade' },
];

describe('#660 item 1 revert: restore-risk booleans converge via set-default, not remove', () => {
  for (const c of CASES) {
    it(`${c.resourceType} ${c.flag}=false reverts as set-default \`add true\`, NOT a remove`, () => {
      const f: Finding = {
        tier: 'undeclared',
        unrecorded: true,
        logicalId: 'R',
        physicalId: 'r-phys',
        resourceType: c.resourceType,
        path: c.flag,
        actual: false,
      };
      const plan = buildRevertPlan([f], undefined, { removeUnrecorded: true });
      expect(plan.items).toHaveLength(1);
      expect(plan.items[0]!.ops[0]).toMatchObject({
        op: 'add',
        path: `/${c.flag}`,
        value: true,
      });
    });
  }
});
