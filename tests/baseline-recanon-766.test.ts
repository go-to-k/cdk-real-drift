import { describe, expect, it } from 'vite-plus/test';
import { baselineValueMatches } from '../src/baseline/baseline-file.js';
import { stripAwsTagsDeep } from '../src/normalize/noise.js';
import { canonicalizeForCompare } from '../src/normalize/pipeline.js';
import { stripCcApiAwsManagedFields } from '../src/normalize/cc-api-strip.js';

describe('#766 baselineValueMatches re-applies the full live-value strip pipeline', () => {
  const strip = (v: unknown): unknown =>
    canonicalizeForCompare(stripAwsTagsDeep(stripCcApiAwsManagedFields(v as never)));

  it('(recanon) baseline recorded WITH an AWS-managed field matches the stripped live value', () => {
    const recordedOldShape = {
      Runtime: 'nodejs20.x',
      LastModified: '2024-01-01T00:00:00Z',
      RevisionId: 'abc-123-def',
    };
    const liveStripped = strip({
      Runtime: 'nodejs20.x',
      LastModified: '2099-12-31T00:00:00Z',
      RevisionId: 'zzz-999',
    });
    expect(Object.keys(recordedOldShape)).toContain('LastModified');
    expect(Object.keys(liveStripped as object)).not.toContain('LastModified');
    expect(baselineValueMatches(recordedOldShape, liveStripped, 'AWS::Lambda::Function')).toBe(
      true
    );
  });

  it('(recanon) baseline recorded WITH an aws:* tag matches the aws:*-stripped live value', () => {
    const recordedOldShape = [
      { Key: 'Team', Value: 'platform' },
      { Key: 'aws:cloudformation:stack-name', Value: 'MyStack' },
    ];
    const liveStripped = strip([
      { Key: 'aws:cloudformation:stack-name', Value: 'MyStack' },
      { Key: 'Team', Value: 'platform' },
    ]);
    expect(baselineValueMatches(recordedOldShape, liveStripped)).toBe(true);
  });

  it('(recanon) a managed field nested inside the value is also folded', () => {
    const recordedOldShape = {
      LoggingConfiguration: { Level: 'ALL', CreatedAt: '2024-01-01T00:00:00Z' },
    };
    const liveStripped = strip({
      LoggingConfiguration: { Level: 'ALL', CreatedAt: '2030-06-06T00:00:00Z' },
    });
    expect(
      baselineValueMatches(recordedOldShape, liveStripped, 'AWS::StepFunctions::StateMachine')
    ).toBe(true);
  });

  it('(negative) a real user-value change still surfaces as changed', () => {
    const recorded = { Runtime: 'nodejs20.x', LastModified: '2024-01-01T00:00:00Z' };
    const changed = strip({ Runtime: 'nodejs22.x', LastModified: '2024-01-01T00:00:00Z' });
    expect(baselineValueMatches(recorded, changed, 'AWS::Lambda::Function')).toBe(false);
  });

  it('(negative) a real (non-aws:*) tag change still surfaces as changed', () => {
    const recorded = [
      { Key: 'Team', Value: 'platform' },
      { Key: 'aws:cloudformation:stack-name', Value: 'MyStack' },
    ];
    const changed = strip([{ Key: 'Team', Value: 'CHANGED' }]);
    expect(baselineValueMatches(recorded, changed)).toBe(false);
  });

  it('(reflexive) a value recorded under TODAY rules still matches itself', () => {
    const v = { Runtime: 'nodejs20.x', Tags: [{ Key: 'Team', Value: 'platform' }] };
    expect(baselineValueMatches(v, v, 'AWS::Lambda::Function')).toBe(true);
  });
});
