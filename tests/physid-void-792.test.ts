import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  applyBaseline,
  type BaselineFile,
  loadBaseline,
  writeBaseline,
} from '../src/baseline/baseline-file.js';
import type { Finding } from '../src/types.js';

const atDef = (logicalId: string, path: string, value: unknown): Finding => ({
  tier: 'atDefault',
  logicalId,
  resourceType: 'AWS::SQS::Queue',
  path,
  actual: value,
});

async function inTmp<T>(fn: () => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'cdkrd-792-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    return await fn();
  } finally {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  }
}

describe('#792 — zero-entry complete resource keeps its physical id so #674 void fires', () => {
  const recordZeroEntryComplete = async (): Promise<BaselineFile> =>
    inTmp(async () => {
      await writeBaseline('s', 'r', '111122223333', [], '{"Resources":{}}', undefined, {
        allLogicalIds: ['Q'],
        physicalIdByLogical: new Map([['Q', 'phys-old']]),
      });
      const b = await loadBaseline('s', '111122223333', 'r');
      if (!b) throw new Error('baseline should have been written');
      return b;
    });

  it('persists the physical id for a zero-entry complete resource', async () => {
    const b = await recordZeroEntryComplete();
    expect(b.recordedPhysicalIds?.Q).toBe('phys-old');
    expect(b.completeResources).toContain('Q');
    expect(b.recorded).toEqual([]);
  });

  it('voids the fresh AWS default of a REPLACED zero-entry complete resource (no false "appeared since record")', async () => {
    const b = await recordZeroEntryComplete();
    // The value must be non-default, or it folds to atDefault instead of arriving as `undeclared`.
    const warnings: string[] = [];
    const out = applyBaseline(
      [
        {
          tier: 'undeclared',
          logicalId: 'Q',
          resourceType: 'AWS::SQS::Queue',
          path: 'VisibilityTimeout',
          actual: 999,
        },
      ],
      b,
      {
        physicalIdByLogical: new Map([['Q', 'phys-new']]),
        warn: (m) => warnings.push(m),
      }
    );
    const q = out.find((f) => f.logicalId === 'Q' && f.path === 'VisibilityTimeout');
    expect(q?.note).not.toBe('appeared since record');
    expect(q?.unrecorded).toBe(true);
    expect(warnings.some((w) => w.includes('since REPLACED by a deploy'))).toBe(false);
  });

  it('a MATCHING physical id keeps normal behavior: a new undeclared value on a complete resource DOES surface', async () => {
    const b = await recordZeroEntryComplete();
    const out = applyBaseline(
      [
        {
          tier: 'undeclared',
          logicalId: 'Q',
          resourceType: 'AWS::SQS::Queue',
          path: 'VisibilityTimeout',
          actual: 999,
        },
      ],
      b,
      { physicalIdByLogical: new Map([['Q', 'phys-old']]) }
    );
    const q = out.find((f) => f.logicalId === 'Q' && f.path === 'VisibilityTimeout');
    expect(q?.note).toBe('appeared since record');
    expect(q?.unrecorded).toBeUndefined();
  });

  it('an atDefault value on a same-id complete resource still folds (control: replacement not needed to fold a real default)', async () => {
    const b = await recordZeroEntryComplete();
    const out = applyBaseline([atDef('Q', 'VisibilityTimeout', 30)], b, {
      physicalIdByLogical: new Map([['Q', 'phys-old']]),
    });
    expect(out.some((f) => f.tier === 'undeclared')).toBe(false);
  });
});
