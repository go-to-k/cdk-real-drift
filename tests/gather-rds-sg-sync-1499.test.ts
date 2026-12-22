import { describe, expect, it } from 'vite-plus/test';
import { DEFAULT_SG_LIST_TYPES } from '../src/commands/gather.js';
import {
  classifyResource,
  DEFAULT_SG_LIST_PATHS,
  shouldFoldDefaultSgList,
} from '../src/diff/classify.js';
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

const DEFAULT_SG = 'sg-0a26e23e2310ee0c9';
const ROGUE_SG = 'sg-0deadbeefdeadbeef';
const tierOf = (findings: Finding[], path: string) => findings.find((f) => f.path === path)?.tier;

const CASES: { type: string; key: string }[] = [
  { type: 'AWS::RDS::DBCluster', key: 'VpcSecurityGroupIds' },
  { type: 'AWS::RDS::DBInstance', key: 'VPCSecurityGroups' },
  { type: 'AWS::DocDB::DBCluster', key: 'VpcSecurityGroupIds' },
  { type: 'AWS::EC2::Instance', key: 'SecurityGroupIds' },
];

describe('#1499 RDS/DocDB default-SG gate: classify/gather sync', () => {
  for (const { type, key } of CASES) {
    describe(type, () => {
      const res: DesiredResource = {
        logicalId: 'Db',
        resourceType: type,
        physicalId: 'huntdb',
        declared: {},
      };
      const defaultSgIds = new Set([DEFAULT_SG]);

      it('gather registers the type so the default-SG prefetch fires (classify/gather sync)', () => {
        expect(DEFAULT_SG_LIST_TYPES.has(type)).toBe(true);
      });

      it('folds a single VPC-default SG to atDefault (undeclared, gated)', () => {
        const f = classifyResource(res, { [key]: [DEFAULT_SG] }, emptySchema, { defaultSgIds });
        expect(tierOf(f, key)).toBe('atDefault');
      });

      it('surfaces an out-of-band SG APPEND (2-element list)', () => {
        const f = classifyResource(res, { [key]: [DEFAULT_SG, ROGUE_SG] }, emptySchema, {
          defaultSgIds,
        });
        expect(tierOf(f, key)).toBe('undeclared');
      });

      it('surfaces an out-of-band SG SWAP (single non-default SG)', () => {
        const f = classifyResource(res, { [key]: [ROGUE_SG] }, emptySchema, { defaultSgIds });
        expect(tierOf(f, key)).toBe('undeclared');
      });

      it('shouldFoldDefaultSgList: fold the default, surface the swap, fail open when unresolved', () => {
        expect(shouldFoldDefaultSgList(type, key, [DEFAULT_SG], defaultSgIds)).toBe(true);
        expect(shouldFoldDefaultSgList(type, key, [DEFAULT_SG, ROGUE_SG], defaultSgIds)).toBe(
          false
        );
        expect(shouldFoldDefaultSgList(type, key, [ROGUE_SG], defaultSgIds)).toBe(false);
        expect(shouldFoldDefaultSgList(type, key, [ROGUE_SG], new Set())).toBe(true);
      });
    });
  }
});

describe('classify/gather default-SG registration sync-guard', () => {
  it('every DEFAULT_SG_LIST_PATHS type is registered in gather DEFAULT_SG_LIST_TYPES', () => {
    const missing = Object.keys(DEFAULT_SG_LIST_PATHS).filter((t) => !DEFAULT_SG_LIST_TYPES.has(t));
    expect(missing).toEqual([]);
  });
});
