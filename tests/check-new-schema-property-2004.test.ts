// #2004 call-site guard: runCheck must reconcile with the CURRENT schema, so a live-only
// property AWS added to the registry schema after the record is inventory and
// `check --fail` exits 0. Drives runCheck end to end with gather mocked (no AWS).
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { baselinePath } from '../src/baseline/baseline-file.js';
import type { StackJsonReport } from '../src/report/report.js';

vi.mock('../src/commands/resolve-stacks.js', () => ({
  resolveStacks: () => Promise.resolve([{ stackName: 'S2004', region: 'us-east-1', template: {} }]),
}));
vi.mock('../src/commands/gather.js', () => ({
  gatherFindings: () =>
    Promise.resolve({
      desired: {
        stackName: 'S2004',
        region: 'us-east-1',
        accountId: '111122223333',
        resources: [{ logicalId: 'Role', resourceType: 'AWS::IAM::Role', declared: {} }],
        rawTemplate: '{}',
        ctx: {},
        schemaPropertiesByType: { 'AWS::IAM::Role': ['MaxSigninSessionDuration', 'RoleName'] },
      },
      findings: [
        {
          tier: 'undeclared',
          logicalId: 'Role',
          resourceType: 'AWS::IAM::Role',
          path: 'MaxSigninSessionDuration',
          actual: 3600,
        },
      ],
      schemas: new Map(),
      liveByLogical: new Map(),
    }),
}));

import { runCheck } from '../src/commands/check.js';

describe('#2004 runCheck --fail with a property AWS added after the record', () => {
  let cwd: string;
  let dir: string;
  let out: string[];
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-check-2004-'));
    process.chdir(dir);
    out = [];
    vi.spyOn(console, 'log').mockImplementation((m?: unknown) => {
      out.push(String(m));
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const p = baselinePath('S2004', '111122223333', 'us-east-1');
    await mkdir(dirname(p), { recursive: true });
    await writeFile(
      p,
      JSON.stringify({
        schemaVersion: 2,
        stackName: 'S2004',
        region: 'us-east-1',
        accountId: '111122223333',
        capturedAt: '',
        templateHash: '',
        recorded: [],
        completeResources: ['Role'],
        schemaProperties: { 'AWS::IAM::Role': ['RoleName'] },
      }),
      'utf8'
    );
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('reports it as newSchemaProperty inventory and exits 0', async () => {
    const code = await runCheck(['--json', '--fail', 'S2004']);
    const [el] = JSON.parse(out[0]!) as StackJsonReport[];
    expect(el!.drifted).toBe(0);
    expect(el!.findings[0]!.newSchemaProperty).toBe(true);
    expect(code).toBe(0);
  });
});
