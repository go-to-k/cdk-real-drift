import { describe, expect, it } from 'vite-plus/test';
import {
  applyBaseline,
  type BaselineFile,
  buildRecorded,
  carryForwardUnreadable,
} from '../src/baseline/baseline-file.js';
import type { Finding } from '../src/types.js';

const PARENT = 'Api';
const CHILD = `${PARENT}/m1`;
const METHOD_TYPE = 'AWS::ApiGateway::Method';

function baseline(recorded: BaselineFile['recorded']): BaselineFile {
  return {
    schemaVersion: 2,
    stackName: 's',
    region: 'r',
    accountId: '111122223333',
    capturedAt: '',
    templateHash: '',
    recorded,
    completeResources: [],
  };
}

const recordedAdded = (value: unknown): BaselineFile['recorded'][number] => ({
  logicalId: CHILD,
  resourceType: METHOD_TYPE,
  path: '',
  value,
});

const added = (value: unknown, extra: Partial<Finding> = {}): Finding => ({
  tier: 'added',
  logicalId: CHILD,
  resourceType: METHOD_TYPE,
  path: '',
  physicalId: 'RestApiId|ResourceId|GET',
  actual: value,
  note: 'created out of band — not in your CloudFormation template',
  ...extra,
});

const parentReadSignal = (): Finding => ({
  tier: 'undeclared',
  logicalId: PARENT,
  resourceType: 'AWS::ApiGateway::RestApi',
  path: 'ApiKeySourceType',
  actual: 'HEADER',
});

const parentSkipped = (): Finding => ({
  tier: 'skipped',
  logicalId: PARENT,
  resourceType: 'AWS::ApiGateway::RestApi',
  path: '',
  note: 'added-resource scan: ThrottlingException',
});

describe('#791 added-resource lifecycle (record KEEPS watching)', () => {
  describe('Gap 1 — a recorded added resource DELETED out of band surfaces as drift', () => {
    it('parent WAS read but the child is no longer enumerated -> detect-only "removed since record" finding', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const out = applyBaseline([parentReadSignal()], b, {
        constructPathByLogical: new Map([[CHILD, 'MyStack/Api ▸ GET /']]),
      });
      const removed = out.find(
        (f) => f.logicalId === CHILD && f.note === 'recorded added resource removed since record'
      );
      expect(removed).toBeDefined();
      expect(removed!.tier).toBe('deleted');
      expect(removed!.desired).toBeUndefined();
      expect(removed!.actual).toBeUndefined();
      expect(removed!.physicalId).toBeUndefined();
      expect(removed!.constructPath).toBe('MyStack/Api ▸ GET /');
    });

    it('counts as drift (the parent-read parentReadSignal is itself the only OTHER finding)', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const out = applyBaseline([parentReadSignal()], b);
      expect(out.filter((f) => f.tier === 'deleted' && f.logicalId === CHILD)).toHaveLength(1);
    });
  });

  describe('regression — a recorded added resource STILL present fires neither gap', () => {
    it('unchanged live child is suppressed (still recorded, no false "removed")', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const out = applyBaseline([parentReadSignal(), added({ AuthorizationType: 'NONE' })], b);
      expect(out.find((f) => f.tier === 'deleted')).toBeUndefined();
      expect(out.find((f) => f.logicalId === CHILD)).toBeUndefined();
    });

    it('carryForwardUnreadable KEEPS it (nothing unread) without duplicating', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const findings = [parentReadSignal(), added({ AuthorizationType: 'NONE' })];
      const out = carryForwardUnreadable(buildRecorded(findings), b, findings);
      expect(out.filter((e) => e.logicalId === CHILD && e.path === '')).toHaveLength(1);
    });
  });

  describe('Gap 2 — a throttled parent carries the recorded added child forward', () => {
    it('carryForwardUnreadable preserves the child entry when the PARENT is `skipped`', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const findings = [parentSkipped()];
      expect(buildRecorded(findings)).toHaveLength(0);
      const out = carryForwardUnreadable(buildRecorded(findings), b, findings);
      expect(out).toContainEqual(recordedAdded({ AuthorizationType: 'NONE' }));
    });

    it('a throttled parent is NOT reported deleted by Gap 1 (interaction)', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      const out = applyBaseline([parentSkipped()], b);
      expect(out.find((f) => f.tier === 'deleted' && f.logicalId === CHILD)).toBeUndefined();
      expect(out).toEqual([parentSkipped()]);
    });
  });

  describe('a degenerate empty-findings input never false-reports a deletion', () => {
    it('no signal at all for the parent -> child folds to unread, not "removed"', () => {
      const b = baseline([recordedAdded({ AuthorizationType: 'NONE' })]);
      expect(applyBaseline([], b)).toHaveLength(0);
    });
  });
});
