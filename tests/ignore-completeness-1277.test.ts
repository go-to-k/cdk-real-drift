import { describe, expect, it } from 'vite-plus/test';
import { computeCompleteResources, type RecordedEntry } from '../src/baseline/baseline-file.js';
import { applyIgnores, type IgnoreScope } from '../src/config/config-file.js';
import type { Finding } from '../src/types.js';

const RES = { logicalId: 'Fn', resourceType: 'AWS::Lambda::Function', path: 'Timeout' };
const scope: IgnoreScope = { stackName: 'S', accountId: '111122223333', region: 'us-east-1' };

const declaredFinding = (): Finding => ({ tier: 'declared', ...RES, desired: 3, actual: 30 });
const undeclaredFinding = (): Finding => ({ tier: 'undeclared', ...RES, actual: 30 });
const addedFinding = (): Finding => ({
  tier: 'added',
  logicalId: 'Api',
  resourceType: 'AWS::ApiGateway::RestApi',
  path: '',
});

const ignoreCfg = (path: string) => ({ ignore: [{ path }] });

describe('applyIgnores stamps ignoredFrom provenance (#1277)', () => {
  it('records the original tier when re-tagging a DECLARED finding to ignored', () => {
    const [out] = applyIgnores([declaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    expect(out?.tier).toBe('ignored');
    expect(out?.ignoredFrom).toBe('declared');
  });

  it('records the original tier when re-tagging an UNDECLARED finding to ignored', () => {
    const [out] = applyIgnores([undeclaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    expect(out?.tier).toBe('ignored');
    expect(out?.ignoredFrom).toBe('undeclared');
  });

  it('records the original tier when re-tagging an ADDED finding to ignored', () => {
    const [out] = applyIgnores([addedFinding()], scope, ignoreCfg('Api'));
    expect(out?.tier).toBe('ignored');
    expect(out?.ignoredFrom).toBe('added');
  });

  it('leaves ignoredFrom unset on a non-matching finding (still its own tier)', () => {
    const [out] = applyIgnores([declaredFinding()], scope, ignoreCfg('Fn.SomethingElse'));
    expect(out?.tier).toBe('declared');
    expect(out?.ignoredFrom).toBeUndefined();
  });
});

describe('computeCompleteResources: ignored DECLARED finding leaves completeness untouched (#1277)', () => {
  it('marks the resource complete when a DECLARED finding is ignored (no false demotion)', () => {
    const ignored = applyIgnores([declaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    expect(computeCompleteResources(['Fn'], ignored, [], ['Fn'])).toEqual(['Fn']);
  });

  it('keeps the resource complete even without previousComplete', () => {
    const ignored = applyIgnores([declaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    expect(computeCompleteResources(['Fn'], ignored, [])).toEqual(['Fn']);
  });

  it('marks the resource complete when an ADDED finding is ignored (added origin does not demote)', () => {
    const ignored = applyIgnores([addedFinding()], scope, ignoreCfg('Api'));
    expect(computeCompleteResources(['Api'], ignored, [], ['Api'])).toEqual(['Api']);
  });
});

describe('computeCompleteResources: #1078 UNDECLARED demotion preserved (#1277)', () => {
  it('still DEMOTES for an ignored UNDECLARED value absent from the snapshot', () => {
    const ignored = applyIgnores([undeclaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    expect(ignored[0]?.ignoredFrom).toBe('undeclared');
    expect(computeCompleteResources(['Fn'], ignored, [], ['Fn'])).toEqual([]);
  });

  it('KEEPS complete when the ignored UNDECLARED path IS recorded (carried forward)', () => {
    const ignored = applyIgnores([undeclaredFinding()], scope, ignoreCfg('Fn.Timeout'));
    const recorded: RecordedEntry[] = [{ ...RES, value: 30 }];
    expect(computeCompleteResources(['Fn'], ignored, recorded, ['Fn'])).toEqual(['Fn']);
  });
});
