import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { baselinePath } from '../src/baseline/baseline-file.js';
import type { StackJsonReport } from '../src/report/report.js';

const STACK = 'MyStack';
const ACCOUNT = '111122223333';
const REGION = 'us-east-1';

// The gathered accountId must match the on-disk baseline's account, or the per-account guard
// fires.
vi.mock('../src/commands/resolve-stacks.js', () => ({
  resolveStacks: () =>
    Promise.resolve([{ stackName: 'MyStack', region: 'us-east-1', template: {} }]),
}));
vi.mock('../src/commands/gather.js', () => ({
  gatherFindings: () =>
    Promise.resolve({
      desired: {
        stackName: 'MyStack',
        region: 'us-east-1',
        accountId: '111122223333',
        resources: [],
        rawTemplate: '{}',
        ctx: {},
      },
      findings: [],
      schemas: new Map(),
      liveByLogical: new Map(),
    }),
}));

import { runCheck } from '../src/commands/check.js';

// Schema v2 baseline keeps the schema-v1 warning from firing.
async function writeBaseline(): Promise<void> {
  const p = baselinePath(STACK, ACCOUNT, REGION);
  await mkdir(dirname(p), { recursive: true });
  const file = {
    schemaVersion: 2,
    stackName: STACK,
    region: REGION,
    accountId: ACCOUNT,
    capturedAt: '',
    templateHash: '', // An empty templateHash makes warnTemplateHashDrift a no-op.
    recorded: [],
    completeResources: [],
  };
  await writeFile(p, JSON.stringify(file), 'utf8');
}

const NO_BASELINE_NOTE = 'no .cdkrd baseline yet';

describe('#1095 --json carries a baseline-presence flag + the no-baseline note survives --json', () => {
  let cwd: string;
  let dir: string;
  let out: string[];
  let err: string[];
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-json-baseline-1095-'));
    process.chdir(dir);
    out = [];
    err = [];
    vi.spyOn(console, 'log').mockImplementation((m?: unknown) => {
      out.push(String(m));
    });
    vi.spyOn(console, 'error').mockImplementation((m?: unknown) => {
      err.push(String(m));
    });
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function parsed(): StackJsonReport[] {
    expect(out).toHaveLength(1);
    const value = JSON.parse(out[0]!);
    expect(Array.isArray(value)).toBe(true);
    return value as StackJsonReport[];
  }

  it('--json, NO baseline: element carries baseline=false AND the note lands on STDERR', async () => {
    const code = await runCheck(['--json', STACK]);

    const el = parsed()[0]!;
    expect(el.baseline).toBe(false);
    expect(el.drifted).toBe(0);
    expect(err.join('\n')).toContain(NO_BASELINE_NOTE);
    expect(out.join('\n')).not.toContain(NO_BASELINE_NOTE);
    expect(code).toBe(0);
  });

  it('--json, WITH baseline: element carries baseline=true AND no no-baseline note', async () => {
    await writeBaseline();
    const code = await runCheck(['--json', STACK]);

    const el = parsed()[0]!;
    expect(el.baseline).toBe(true);
    expect(el.drifted).toBe(0);
    expect(err.join('\n')).not.toContain(NO_BASELINE_NOTE);
    expect(code).toBe(0);
  });
});
