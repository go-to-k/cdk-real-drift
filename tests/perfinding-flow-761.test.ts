import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('@clack/prompts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, select: vi.fn(), isCancel: () => false };
});

vi.mock('../src/commands/action-picker.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return { ...actual, actionPicker: vi.fn() };
});

vi.mock('../src/commands/stack-actions.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    revertStack: vi.fn().mockResolvedValue({ exit: 0, aborted: false }),
    ignoreStack: vi.fn().mockResolvedValue({ wrote: true, refused: false, added: 1 }),
    recordStack: vi.fn().mockResolvedValue({ wrote: true, refused: false }),
  };
});

vi.mock('../src/config/config-file.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    loadConfig: vi.fn(),
    applyIgnores: vi.fn(),
  };
});

import { select } from '@clack/prompts';
import { actionPicker } from '../src/commands/action-picker.js';
import { ignoreStack, recordStack, revertStack } from '../src/commands/stack-actions.js';
import { applyIgnores, loadConfig } from '../src/config/config-file.js';
import { resolveInteractively } from '../src/commands/interactive-resolve.js';
import type { Finding } from '../src/types.js';

const undeclaredDrift: Finding = {
  tier: 'undeclared',
  logicalId: 'R',
  physicalId: 'r-phys',
  resourceType: 'AWS::S3::Bucket',
  path: 'OwnershipControls',
  actual: 'x',
};
const declaredDrift: Finding = {
  tier: 'declared',
  logicalId: 'B',
  physicalId: 'b-phys',
  resourceType: 'AWS::S3::Bucket',
  path: 'VersioningConfiguration.Status',
  desired: 'Enabled',
  actual: 'Suspended',
};

const preConfig = { version: 1, ignore: [] } as const;
const postConfig = { version: 1, ignore: [{ path: 'R.OwnershipControls' }] } as const;

const params = (findings: Finding[]) =>
  ({
    stackName: 'S',
    region: 'us-east-1',
    desired: {
      accountId: '111122223333',
      resources: [
        { logicalId: 'R', resourceType: 'AWS::S3::Bucket', declared: {} },
        { logicalId: 'B', resourceType: 'AWS::S3::Bucket', declared: {} },
      ],
    },
    findings,
    reconciled: findings,
    baseline: { schemaVersion: 1, recorded: [] },
    schemas: new Map(),
    liveByLogical: new Map(),
    config: preConfig,
    code: 1,
    yes: false,
    removeUnrecorded: false,
    verbose: false,
  }) as unknown as Parameters<typeof resolveInteractively>[0];

let notes: string[];
const errSpy = vi.spyOn(console, 'error');

beforeEach(() => {
  vi.mocked(select).mockReset();
  vi.mocked(actionPicker).mockReset();
  vi.mocked(revertStack).mockClear();
  vi.mocked(recordStack).mockClear();
  vi.mocked(ignoreStack).mockClear();
  vi.mocked(revertStack).mockResolvedValue({ exit: 0, aborted: false });
  vi.mocked(recordStack).mockResolvedValue({ wrote: true, refused: false });
  vi.mocked(ignoreStack).mockResolvedValue({ wrote: true, refused: false, added: 1 });
  vi.mocked(applyIgnores).mockImplementation(
    (findings: Finding[]) => findings as unknown as ReturnType<typeof applyIgnores>
  );
  vi.mocked(loadConfig).mockResolvedValue(
    postConfig as unknown as Awaited<ReturnType<typeof loadConfig>>
  );
  notes = [];
  errSpy.mockClear();
  errSpy.mockImplementation((...a: unknown[]) => {
    notes.push(a.join(' '));
  });
});

describe('#761 Bug A — a CANCELLED per-finding revert is not "applied" nor terminal', () => {
  it('cancelled revert (outcome.aborted) → awsMutated false (menu re-shows) + note says "cancelled"', async () => {
    vi.mocked(select).mockResolvedValueOnce('per-finding').mockResolvedValueOnce('nothing');
    vi.mocked(actionPicker).mockResolvedValueOnce(['revert', 'revert']);
    vi.mocked(revertStack).mockResolvedValueOnce({ exit: 0, aborted: true });

    await resolveInteractively(params([undeclaredDrift, declaredDrift]));

    expect(vi.mocked(select)).toHaveBeenCalledTimes(2);
    const note = notes.find((n) => n.includes('per-finding decisions applied'));
    expect(note).toBeDefined();
    expect(note!).toContain('2 revert cancelled');
    const appliedSegment = note!.slice(0, note!.indexOf(' (2 revert cancelled)'));
    expect(appliedSegment).not.toMatch(/revert/);
    expect(appliedSegment).toContain('nothing selected');
  });

  it('applied revert (not aborted) → awsMutated true (terminal, menu NOT re-shown) + note says the revert', async () => {
    vi.mocked(select).mockResolvedValueOnce('per-finding');
    vi.mocked(actionPicker).mockResolvedValueOnce(['revert', 'revert']);
    vi.mocked(revertStack).mockResolvedValueOnce({ exit: 0, aborted: false });

    await resolveInteractively(params([undeclaredDrift, declaredDrift]));

    expect(vi.mocked(select)).toHaveBeenCalledTimes(1);
    const note = notes.find((n) => n.includes('per-finding decisions applied'));
    expect(note).toBeDefined();
    expect(note!).not.toContain('cancelled');
    expect(note!).toContain('2 revert');
  });
});

describe('#761 Bug B — record sees the ignore rules written earlier in the same pass', () => {
  it('ignore X + record Y → record runs AFTER ignore with a RELOADED (post-ignore) config', async () => {
    const ignoreMe: Finding = { ...undeclaredDrift, logicalId: 'R', path: 'OwnershipControls' };
    const recordMe: Finding = { ...undeclaredDrift, logicalId: 'B', path: 'ObjectLockEnabled' };
    vi.mocked(select).mockResolvedValueOnce('per-finding').mockResolvedValueOnce('nothing');
    vi.mocked(actionPicker).mockResolvedValueOnce(['ignore', 'record']);

    await resolveInteractively(params([ignoreMe, recordMe]));

    expect(ignoreStack).toHaveBeenCalledTimes(1);
    expect(recordStack).toHaveBeenCalledTimes(1);
    const recordOrder = vi.mocked(recordStack).mock.invocationCallOrder[0]!;
    const ignoreOrder = vi.mocked(ignoreStack).mock.invocationCallOrder[0]!;
    expect(ignoreOrder).toBeLessThan(recordOrder);

    const postIgnoreCall = vi
      .mocked(applyIgnores)
      .mock.calls.find((c) => c[2] === (postConfig as unknown));
    expect(postIgnoreCall).toBeDefined();
  });

  it('record with NO ignore in the same pass does NOT force a config reload before record', async () => {
    const recordMe: Finding = { ...undeclaredDrift, logicalId: 'B', path: 'ObjectLockEnabled' };
    const other: Finding = { ...undeclaredDrift, logicalId: 'R', path: 'OwnershipControls' };
    vi.mocked(select).mockResolvedValueOnce('per-finding').mockResolvedValueOnce('nothing');
    vi.mocked(actionPicker).mockResolvedValueOnce(['record', 'skip']);

    await resolveInteractively(params([recordMe, other]));

    expect(ignoreStack).not.toHaveBeenCalled();
    expect(recordStack).toHaveBeenCalledTimes(1);
    const recordFindingsCall = vi
      .mocked(applyIgnores)
      .mock.calls.find((c) => c[2] === (preConfig as unknown));
    expect(recordFindingsCall).toBeDefined();
  });
});

describe('#2004 per-finding: values sent to revert / ignore are not auto-recorded', () => {
  it('record Y + revert X + ignore Z → recordStack gets X and Z as notAutoRecordKeys', async () => {
    const recordMe: Finding = { ...undeclaredDrift, logicalId: 'B', path: 'ObjectLockEnabled' };
    const revertMe: Finding = { ...undeclaredDrift, logicalId: 'R', path: 'OwnershipControls' };
    const ignoreMe: Finding = { ...undeclaredDrift, logicalId: 'R', path: 'Tags' };
    vi.mocked(select).mockResolvedValueOnce('per-finding');
    vi.mocked(actionPicker).mockResolvedValueOnce(['record', 'revert', 'ignore']);

    await resolveInteractively(params([recordMe, revertMe, ignoreMe]));

    expect(recordStack).toHaveBeenCalledTimes(1);
    const arg = vi.mocked(recordStack).mock.calls[0]![0];
    expect([...arg.preselectedKeys!]).toEqual(['B::ObjectLockEnabled']);
    expect([...arg.notAutoRecordKeys!].sort()).toEqual(['R::OwnershipControls', 'R::Tags']);
  });
});
