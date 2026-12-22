import { describe, expect, it } from 'vite-plus/test';
import { applyBaseline, type BaselineFile } from '../src/baseline/baseline-file.js';
import type { Finding } from '../src/types.js';

const OLD_TYPE = 'AWS::SQS::Queue';
const NEW_TYPE = 'AWS::SNS::Topic';

function baseline(recorded: BaselineFile['recorded']): BaselineFile {
  return {
    schemaVersion: 2,
    stackName: 's',
    region: 'r',
    accountId: '111122223333',
    capturedAt: '',
    templateHash: '',
    recorded,
    completeResources: recorded.map((e) => e.logicalId),
  };
}

const undeclared = (
  logicalId: string,
  resourceType: string,
  path: string,
  actual: unknown
): Finding => ({
  tier: 'undeclared',
  logicalId,
  resourceType,
  path,
  actual,
});

describe('#793 resourceType-mismatch void guard', () => {
  it('a same-logicalId same-value entry of a DIFFERENT type does not suppress the live value', () => {
    const b = baseline([{ logicalId: 'R', resourceType: OLD_TYPE, path: 'X', value: 30 }]);
    const live = [undeclared('R', NEW_TYPE, 'X', 30)];
    const out = applyBaseline(live, b, {});
    expect(out).toHaveLength(1);
    expect(out[0]?.resourceType).toBe(NEW_TYPE);
    expect(out[0]?.note).toMatch(/appeared since record/);
  });

  it('no synthetic "removed since record" finding pairs the OLD type with the new resource', () => {
    const b = baseline([
      { logicalId: 'R', resourceType: OLD_TYPE, path: 'OldOnlyProp', value: 'v' },
    ]);
    const live = [undeclared('R', NEW_TYPE, 'DifferentProp', 'w')];
    const out = applyBaseline(live, b, {
      physicalIdByLogical: new Map([['R', 'arn:new-topic']]),
    });
    const stale = out.find(
      (f) => f.resourceType === OLD_TYPE && f.note === 'baseline value removed since record'
    );
    expect(stale).toBeUndefined();
    expect(out.some((f) => f.path === 'OldOnlyProp')).toBe(false);
  });

  it('a SAME-type entry still matches and suppresses (guard does not over-void)', () => {
    const b = baseline([{ logicalId: 'R', resourceType: OLD_TYPE, path: 'X', value: 30 }]);
    const live = [undeclared('R', OLD_TYPE, 'X', 30)];
    const out = applyBaseline(live, b, {});
    expect(out).toHaveLength(0);
  });

  it('a SAME-type entry whose value changed still surfaces as drift', () => {
    const b = baseline([{ logicalId: 'R', resourceType: OLD_TYPE, path: 'X', value: 30 }]);
    const live = [undeclared('R', OLD_TYPE, 'X', 999)];
    const out = applyBaseline(live, b, {});
    expect(out).toHaveLength(1);
    expect(out[0]?.tier).toBe('undeclared');
    expect(out[0]?.actual).toBe(999);
  });

  it("an entry for a logicalId with NO live finding (unread) keeps today's behavior", () => {
    const b = baseline([{ logicalId: 'R', resourceType: OLD_TYPE, path: 'X', value: 30 }]);
    const out = applyBaseline([], b, {});
    const removal = out.find((f) => f.note === 'baseline value removed since record');
    expect(removal?.resourceType).toBe(OLD_TYPE);
  });
});
