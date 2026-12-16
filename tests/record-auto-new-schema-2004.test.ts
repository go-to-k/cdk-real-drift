// #2004: a value flagged `newSchemaProperty` (AWS added the property to the resource schema
// after the last record) is a pre-existing AWS-assigned value, not a user decision, so every
// path that writes the baseline records it automatically. recordStack is the single writer:
// the record verb, check's menu "record" (recordAll) and check's per-finding picker
// (preselectedKeys) all go through it. Only `ignore` keeps such a value out of the baseline.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

let offered: { value: string; label: string; selected: boolean }[] | undefined;
const notes: string[] = [];
let header = '';
vi.mock('../src/commands/bulk-multiselect.js', () => ({
  bulkMultiselect: (
    message: string,
    options: { value: string; label: string; selected: boolean }[]
  ) => {
    header = message;
    offered = options;
    return Promise.resolve([]); // the user selects nothing
  },
}));
const confirmed: string[] = [];
vi.mock('@clack/prompts', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    confirm: (o: { message: string }) => {
      confirmed.push(o.message);
      return Promise.resolve(true);
    },
    isCancel: () => false,
  };
});

import {
  type BaselineFile,
  baselinePath,
  recordedKey,
  writeBaselineFile,
} from '../src/baseline/baseline-file.js';
import { newSchemaPropertyKeys, recordStack } from '../src/commands/stack-actions.js';
import type { Desired } from '../src/desired/template-adapter.js';
import type { Finding } from '../src/types.js';

const ROLE = 'AWS::IAM::Role';
const OLD = ['MaxSessionDuration', 'RoleName'];
const NOW = [...OLD, 'MaxSigninSessionDuration', 'Policies'].sort();

const desired = {
  stackName: 'Auto2004',
  region: 'auto-2004-region',
  accountId: '999988887777',
  resources: [
    { logicalId: 'Role', resourceType: ROLE, physicalId: 'role-phys', declared: {} },
    { logicalId: 'Other', resourceType: ROLE, physicalId: 'other-phys', declared: {} },
  ],
  rawTemplate: '{}',
  ctx: {},
  schemaPropertiesByType: { [ROLE]: NOW },
  schemaPropertyPathsByType: { [ROLE]: ['Policies.*.PolicyName', 'Policies.*.NewSub'] },
} as unknown as Desired;

const prior: BaselineFile = {
  schemaVersion: 2,
  stackName: desired.stackName,
  region: desired.region,
  accountId: desired.accountId,
  capturedAt: '',
  templateHash: '',
  recorded: [],
  completeResources: ['Role'], // `Other` is not complete: its value is an ordinary decision
  schemaProperties: { [ROLE]: [...OLD, 'Policies'] },
  schemaPropertyPaths: { [ROLE]: ['Policies.*.PolicyName'] },
};

const newValue: Finding = {
  tier: 'undeclared',
  logicalId: 'Role',
  resourceType: ROLE,
  path: 'MaxSigninSessionDuration',
  actual: 3600,
};
// a sub-property AWS added under an existing (stamped) property
const nestedValue: Finding = {
  tier: 'undeclared',
  logicalId: 'Role',
  resourceType: ROLE,
  path: 'Policies[p1].NewSub',
  actual: 'v',
};
const ordinary: Finding = {
  tier: 'undeclared',
  logicalId: 'Other',
  resourceType: ROLE,
  path: 'MaxSessionDuration',
  actual: 7200,
};

async function recordedPaths(): Promise<string[]> {
  const raw = JSON.parse(
    await readFile(baselinePath(desired.stackName, desired.accountId, desired.region), 'utf8')
  ) as BaselineFile;
  return raw.recorded.map((e) => `${e.logicalId}.${e.path}`).sort();
}

describe('#2004 record auto-records new-schema values on every path', () => {
  let cwd: string;
  let dir: string;
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-auto-2004-'));
    process.chdir(dir);
    await writeBaselineFile(prior);
    offered = undefined;
    header = '';
    confirmed.length = 0;
    notes.length = 0;
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => {
      notes.push(a.join(' '));
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });
  const run = (
    findings: Finding[],
    extra: {
      yes?: boolean;
      interactive?: boolean;
      preselectedKeys?: Set<string>;
      notAutoRecordKeys?: Set<string>;
    } = {}
  ) =>
    recordStack({
      stackName: desired.stackName,
      region: desired.region,
      desired,
      findings,
      yes: extra.yes ?? false,
      interactive: extra.interactive ?? true,
      ...(extra.preselectedKeys && { preselectedKeys: extra.preselectedKeys }),
      ...(extra.notAutoRecordKeys && { notAutoRecordKeys: extra.notAutoRecordKeys }),
    });
  const autoNote = (n: number): string | undefined =>
    notes.find((m) => m.includes(`+${n} new schema property value(s) recorded automatically`));
  const ignored: Finding = { ...newValue, tier: 'ignored', ignoredFrom: 'undeclared' };

  it('identifies exactly the new-schema values', () => {
    expect([...newSchemaPropertyKeys([newValue, ordinary], prior, desired)]).toEqual([
      recordedKey(newValue),
    ]);
    expect(newSchemaPropertyKeys([newValue], undefined, desired).size).toBe(0);
  });

  it('record multiselect (record verb / check menu): not a row, disclosed, recorded', async () => {
    const res = await run([newValue, ordinary]);
    expect(res.wrote).toBe(true);
    expect(offered?.map((o) => o.value)).toEqual([recordedKey(ordinary)]);
    expect(header).toContain('+1 new schema property value(s) recorded automatically');
    expect(await recordedPaths()).toEqual(['Role.MaxSigninSessionDuration']);
  });

  it('only new-schema values: a Yes/No replaces the empty multiselect, and they record', async () => {
    await run([newValue]);
    expect(offered).toBeUndefined();
    expect(confirmed[0]).toContain('1 new schema property value(s)');
    expect(await recordedPaths()).toEqual(['Role.MaxSigninSessionDuration']);
  });

  it('NESTED new path: not a row, disclosed, recorded through the multiselect', async () => {
    await run([nestedValue, ordinary]);
    expect(offered?.map((o) => o.value)).toEqual([recordedKey(ordinary)]);
    expect(header).toContain('+1 new schema property value(s) recorded automatically');
    expect(await recordedPaths()).toEqual(['Role.Policies[p1].NewSub']);
  });

  it('an IGNORED new-schema value is not recorded (multiselect and picker paths)', async () => {
    await run([ignored, ordinary]);
    expect(offered?.map((o) => o.value)).toEqual([recordedKey(ordinary)]);
    expect(header).not.toContain('recorded automatically');
    await run([ignored, ordinary], { preselectedKeys: new Set([recordedKey(ordinary)]) });
    expect(await recordedPaths()).toEqual(['Other.MaxSessionDuration']);
  });

  it('per-finding picker: a value chosen for revert / ignore in the same run is not auto-recorded', async () => {
    await run([newValue, nestedValue, ordinary], {
      preselectedKeys: new Set([recordedKey(ordinary)]),
      notAutoRecordKeys: new Set([recordedKey(newValue)]),
    });
    expect(await recordedPaths()).toEqual(['Other.MaxSessionDuration', 'Role.Policies[p1].NewSub']);
    expect(autoNote(1)).toBeDefined();
  });

  it('non-interactive without --yes still refuses, even when only new-schema values exist', async () => {
    const res = await run([newValue], { interactive: false });
    expect(res).toEqual({ wrote: false, refused: true });
    expect(notes.some((m) => m.includes('record needs a decision'))).toBe(true);
  });

  it('per-finding picker (preselectedKeys): rides along with any chosen record', async () => {
    await run([newValue, ordinary], { preselectedKeys: new Set([recordedKey(ordinary)]) });
    expect(autoNote(1)).toBeDefined();
    expect(await recordedPaths()).toEqual([
      'Other.MaxSessionDuration',
      'Role.MaxSigninSessionDuration',
    ]);
  });

  it('--yes records it with everything else', async () => {
    await run([newValue, ordinary], { yes: true });
    expect(autoNote(1)).toBeDefined();
    expect(await recordedPaths()).toEqual([
      'Other.MaxSessionDuration',
      'Role.MaxSigninSessionDuration',
    ]);
  });

  it('an IGNORED new-schema value is not recorded under --yes either', async () => {
    await run([ignored, ordinary], { yes: true });
    expect(await recordedPaths()).toEqual(['Other.MaxSessionDuration']);
  });
});
