import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  applyBaseline,
  type BaselineFile,
  baselinePath,
  carryForwardIgnored,
  computeCompleteResources,
  type RecordedEntry,
} from '../src/baseline/baseline-file.js';
import { recordStack } from '../src/commands/stack-actions.js';
import type { Desired } from '../src/desired/template-adapter.js';
import type { Finding } from '../src/types.js';

const RES = { logicalId: 'Res', resourceType: 'AWS::S3::Bucket', path: 'OwnershipControls' };

const undeclaredFinding = (actual: unknown): Finding => ({ tier: 'undeclared', ...RES, actual });
const ignoredFinding = (actual: unknown): Finding => ({
  tier: 'ignored',
  ...RES,
  actual,
  note: 'ignored by config rule "Res.OwnershipControls"',
  // `ignoredFrom` must stay 'undeclared': a declared origin would not demote resource
  // completeness.
  ignoredFrom: 'undeclared',
});

describe('carryForwardIgnored (#1078 — preserve an endorsed entry across an ignore-era record)', () => {
  const priorEntry: RecordedEntry = { ...RES, value: 'V' };
  const b = (recorded: RecordedEntry[]): BaselineFile => ({
    schemaVersion: 2,
    stackName: 's',
    region: 'r',
    accountId: '111122223333',
    capturedAt: '',
    templateHash: '',
    recorded,
    completeResources: ['Res'],
  });

  it('carries a prior recorded entry forward when its path is ignored this run', () => {
    const out = carryForwardIgnored([], b([priorEntry]), [ignoredFinding('V')]);
    expect(out).toEqual([priorEntry]);
  });

  it('does NOT duplicate an entry already present in the recorded set', () => {
    const out = carryForwardIgnored([priorEntry], b([priorEntry]), [ignoredFinding('V')]);
    expect(out).toEqual([priorEntry]);
  });

  it('carries NOTHING when the ignored path has no prior entry (nothing to preserve)', () => {
    expect(carryForwardIgnored([], b([]), [ignoredFinding('V')])).toEqual([]);
  });

  it('is a no-op when nothing is ignored this run', () => {
    const other: Finding = { tier: 'undeclared', ...RES, actual: 'V' };
    expect(carryForwardIgnored([], b([priorEntry]), [other])).toEqual([]);
  });

  it('is a no-op with no existing baseline', () => {
    expect(carryForwardIgnored([], undefined, [ignoredFinding('V')])).toEqual([]);
  });
});

describe('computeCompleteResources (#1078 — an ignored-and-unrecorded path blocks/demotes completeness)', () => {
  it('does NOT mark a resource complete when an ignored value is absent from the recorded set', () => {
    const complete = computeCompleteResources(['Res'], [ignoredFinding('V')], []);
    expect(complete).toEqual([]);
  });

  it('DEMOTES a previously-complete resource for an ignored-and-unrecorded path (overrides monotonicity)', () => {
    const complete = computeCompleteResources(['Res'], [ignoredFinding('V')], [], ['Res']);
    expect(complete).toEqual([]);
  });

  it('KEEPS a resource complete when the ignored path IS in the recorded set (carried forward)', () => {
    const recorded: RecordedEntry[] = [{ ...RES, value: 'V' }];
    const complete = computeCompleteResources(['Res'], [ignoredFinding('V')], recorded, ['Res']);
    expect(complete).toEqual(['Res']);
  });

  it('still marks a clean resource complete when nothing is ignored', () => {
    expect(computeCompleteResources(['Res'], [], [])).toEqual(['Res']);
  });
});

describe('ignore -> record -> un-ignore lifecycle (#1078 — untouched value must NOT become confirmed drift)', () => {
  const paths: string[] = [];
  afterEach(() => {
    for (const p of paths.splice(0)) if (existsSync(p)) rmSync(p);
  });

  function makeDesired(): Desired {
    return {
      stackName: 'Unignore1078',
      region: 'ui-1078-region',
      accountId: '999988887777',
      resources: [{ logicalId: 'Res', resourceType: 'AWS::S3::Bucket', declared: {} }],
      rawTemplate: '{}',
      ctx: {},
    } as unknown as Desired;
  }

  function seedBaseline(desired: Desired, recorded: RecordedEntry[], complete: string[]): string {
    const p = baselinePath(desired.stackName, desired.accountId, desired.region);
    mkdirSync(dirname(p), { recursive: true });
    const b: BaselineFile = {
      schemaVersion: 2,
      stackName: desired.stackName,
      region: desired.region,
      accountId: desired.accountId,
      capturedAt: '',
      templateHash: '',
      recorded,
      completeResources: complete,
    };
    writeFileSync(p, JSON.stringify(b), 'utf8');
    paths.push(p);
    return p;
  }

  async function recordWithIgnored(desired: Desired): Promise<BaselineFile> {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await recordStack({
        stackName: desired.stackName,
        region: desired.region,
        desired,
        findings: [ignoredFinding('V')],
        yes: true,
        interactive: false,
      });
      expect(res.wrote).toBe(true);
    } finally {
      spy.mockRestore();
    }
    const p = baselinePath(desired.stackName, desired.accountId, desired.region);
    return JSON.parse(readFileSync(p, 'utf8')) as BaselineFile;
  }

  it('variant 1 (prior entry): the endorsed entry SURVIVES the ignore-era record and un-ignore suppresses it (unchanged)', async () => {
    const desired = makeDesired();
    seedBaseline(desired, [{ ...RES, value: 'V' }], ['Res']);

    const written = await recordWithIgnored(desired);

    expect(written.recorded).toEqual([{ ...RES, value: 'V' }]);

    const out = applyBaseline([undeclaredFinding('V')], written, { allLogicalIds: ['Res'] });
    expect(out).toHaveLength(0);
  });

  it('variant 2 (no prior entry): un-ignore returns the untouched value to `unrecorded`, not confirmed "appeared since record"', async () => {
    const desired = makeDesired();
    seedBaseline(desired, [], []);

    const written = await recordWithIgnored(desired);

    expect(written.completeResources ?? []).not.toContain('Res');
    expect(written.recorded).toEqual([]);

    const out = applyBaseline([undeclaredFinding('V')], written, { allLogicalIds: ['Res'] });
    expect(out).toHaveLength(1);
    expect(out[0]?.tier).toBe('undeclared');
    expect(out[0]?.unrecorded).toBe(true);
    expect(out[0]?.note ?? '').not.toContain('appeared since record');
  });

  it('regression: after un-ignore, a GENUINE later change to a carried (variant-1) value still surfaces as drift', async () => {
    const desired = makeDesired();
    seedBaseline(desired, [{ ...RES, value: 'V' }], ['Res']);
    const written = await recordWithIgnored(desired);
    const out = applyBaseline([undeclaredFinding('V2')], written, { allLogicalIds: ['Res'] });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ tier: 'undeclared', desired: 'V', actual: 'V2' });
  });
});
