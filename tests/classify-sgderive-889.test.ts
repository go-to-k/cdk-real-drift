import { describe, expect, it } from 'vite-plus/test';
import { classifyResource, shouldFoldDefaultSgList } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const emptySchema: SchemaInfo = {
  readOnly: new Set(),
  writeOnly: new Set(),
  createOnly: new Set(),
  readOnlyPaths: [],
  writeOnlyPaths: [],
  createOnlyPaths: [],
  defaults: {},
  defaultPaths: {},
};
const tier = (fs: Finding[], t: string) =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();
const mk = (resourceType: string, declared: Record<string, unknown>): DesiredResource => ({
  logicalId: 'R',
  resourceType,
  physicalId: 'phys',
  declared,
});

const DEFAULT_SG = 'sg-0defau1t00000000';
const ANOTHER_DEFAULT_SG = 'sg-0defau1t99999999';
const ROGUE_SG = 'sg-0rogue00000000000';
const defaultSgIds = new Set([DEFAULT_SG, ANOTHER_DEFAULT_SG]);

const CASES: Array<{ label: string; type: string; key: string }> = [
  { label: 'ENI GroupSet', type: 'AWS::EC2::NetworkInterface', key: 'GroupSet' },
  {
    label: 'ALB SecurityGroups',
    type: 'AWS::ElasticLoadBalancingV2::LoadBalancer',
    key: 'SecurityGroups',
  },
  {
    label: 'Neptune DBCluster VpcSecurityGroupIds',
    type: 'AWS::Neptune::DBCluster',
    key: 'VpcSecurityGroupIds',
  },
  {
    label: 'RDS DBCluster VpcSecurityGroupIds',
    type: 'AWS::RDS::DBCluster',
    key: 'VpcSecurityGroupIds',
  },
  {
    label: 'RDS DBInstance VPCSecurityGroups (legacy plural path)',
    type: 'AWS::RDS::DBInstance',
    key: 'VPCSecurityGroups',
  },
  {
    label: 'DocDB DBCluster VpcSecurityGroupIds',
    type: 'AWS::DocDB::DBCluster',
    key: 'VpcSecurityGroupIds',
  },
];

for (const { label, type, key } of CASES) {
  describe(`#889 ${label} derived VPC-default-SG gate`, () => {
    const res = mk(type, { Description: 'x' });

    it('(a) folds a single VPC-default SG to atDefault (clean deploy, no drift)', () => {
      const f = classifyResource(res, { [key]: [DEFAULT_SG] }, emptySchema, { defaultSgIds });
      expect(tier(f, 'atDefault')).toContain(key);
      expect(tier(f, 'undeclared')).not.toContain(key);
    });

    it('(b) SURFACES a 2-element list (out-of-band SG append)', () => {
      const f = classifyResource(res, { [key]: [DEFAULT_SG, ROGUE_SG] }, emptySchema, {
        defaultSgIds,
      });
      expect(tier(f, 'undeclared')).toContain(key);
      expect(tier(f, 'atDefault')).not.toContain(key);
    });

    it('(c) SURFACES a single NON-default SG (out-of-band SG swap)', () => {
      const f = classifyResource(res, { [key]: [ROGUE_SG] }, emptySchema, { defaultSgIds });
      expect(tier(f, 'undeclared')).toContain(key);
      expect(tier(f, 'atDefault')).not.toContain(key);
    });

    it('(d) FOLDS on lookup failure (defaultSgIds absent → fail open, no first-run FP)', () => {
      const f = classifyResource(res, { [key]: [ROGUE_SG, DEFAULT_SG] }, emptySchema, {});
      expect(tier(f, 'atDefault')).toContain(key);
      expect(tier(f, 'undeclared')).not.toContain(key);
    });

    it('folds a single SG from ANY VPC default in the set', () => {
      const f = classifyResource(res, { [key]: [ANOTHER_DEFAULT_SG] }, emptySchema, {
        defaultSgIds,
      });
      expect(tier(f, 'atDefault')).toContain(key);
    });
  });
}

describe('#889 shouldFoldDefaultSgList (pure decision)', () => {
  it('folds a single default SG, surfaces append/swap, and fails open when unresolved', () => {
    const t = 'AWS::EC2::NetworkInterface';
    expect(shouldFoldDefaultSgList(t, 'GroupSet', [DEFAULT_SG], defaultSgIds)).toBe(true);
    expect(shouldFoldDefaultSgList(t, 'GroupSet', [DEFAULT_SG, ROGUE_SG], defaultSgIds)).toBe(
      false
    );
    expect(shouldFoldDefaultSgList(t, 'GroupSet', [ROGUE_SG], defaultSgIds)).toBe(false);
    expect(shouldFoldDefaultSgList(t, 'GroupSet', [ROGUE_SG], undefined)).toBe(true);
    expect(shouldFoldDefaultSgList(t, 'GroupSet', [ROGUE_SG], new Set())).toBe(true);
    expect(shouldFoldDefaultSgList(t, 'PrivateIpAddress', ['10.0.0.1'], defaultSgIds)).toBe(false);
  });

  it('#976: Neptune DBCluster VpcSecurityGroupIds folds single-default / surfaces swap / fails open', () => {
    const n = 'AWS::Neptune::DBCluster';
    const k = 'VpcSecurityGroupIds';
    expect(shouldFoldDefaultSgList(n, k, [DEFAULT_SG], defaultSgIds)).toBe(true);
    expect(shouldFoldDefaultSgList(n, k, [DEFAULT_SG, ROGUE_SG], defaultSgIds)).toBe(false);
    expect(shouldFoldDefaultSgList(n, k, [ROGUE_SG], defaultSgIds)).toBe(false);
    expect(shouldFoldDefaultSgList(n, k, [ROGUE_SG], undefined)).toBe(true);
    expect(shouldFoldDefaultSgList(n, k, [ROGUE_SG], new Set())).toBe(true);
    expect(shouldFoldDefaultSgList(n, 'DBSubnetGroupName', ['x'], defaultSgIds)).toBe(false);
  });
});
