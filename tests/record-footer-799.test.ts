import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

vi.mock('../src/commands/resolve-stacks.js', () => ({
  resolveStacks: () => Promise.resolve([{ stackName: 'Dev', region: 'us-east-1', template: {} }]),
}));

vi.mock('../src/commands/gather.js', () => ({
  gatherFindings: () => Promise.resolve({ desired: { accountId: '111111111111' }, findings: [] }),
}));

vi.mock('../src/commands/progress.js', () => ({
  gatherWithProgress: (_show: boolean, _label: string, fn: () => unknown) => fn(),
  progressLabel: () => '',
}));

vi.mock('../src/config/config-file.js', () => ({
  loadConfig: () => Promise.resolve({}),
  applyIgnores: (findings: unknown) => findings,
}));

// json must stay false: --json suppresses the footer under test.
vi.mock('../src/cli-args.js', () => ({
  parseCommonArgs: () => ({ profile: undefined, json: false, yes: true, verbose: false }),
  isInteractive: () => false,
}));

const recordStack = vi.fn();
vi.mock('../src/commands/stack-actions.js', () => ({
  recordStack: (...a: unknown[]) => recordStack(...a),
  warnStackStatus: () => {},
}));

import { runRecord } from '../src/commands/record.js';

const FOOTER = 'commit the baseline file(s) so drift is detected against them going forward.';

describe('runRecord — "commit the baseline file(s)" footer is gated on a real write (#799)', () => {
  let logs: string[];
  let origLog: typeof console.log;

  beforeEach(() => {
    recordStack.mockReset();
    logs = [];
    origLog = console.log;
    console.log = (s: unknown) => logs.push(String(s));
  });

  afterEach(() => {
    console.log = origLog;
  });

  it('SUPPRESSES the footer when the record was cancelled (nothing written)', async () => {
    recordStack.mockResolvedValue({ wrote: false, refused: false });
    const rc = await runRecord([]);
    expect(rc).toBe(0);
    expect(logs).not.toContain(FOOTER);
  });

  it('PRINTS the footer when a stack actually wrote a baseline', async () => {
    recordStack.mockResolvedValue({ wrote: true, refused: false });
    const rc = await runRecord([]);
    expect(rc).toBe(0);
    expect(logs).toContain(FOOTER);
  });
});
