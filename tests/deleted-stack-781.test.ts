import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { mockClient } from 'aws-sdk-client-mock';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { baselinePath } from '../src/baseline/baseline-file.js';
import {
  finalCheckExit,
  hasBaselineForStack,
  resolveCallerAccount,
} from '../src/commands/check.js';

const STACK = 'MyStack';
const ACCOUNT = '111122223333';
const REGION = 'us-east-1';

// Must mirror the exit-code math of check.ts's not-deployed catch.
function notDeployedExit(baselinePresent: boolean, fail: boolean, strict: boolean): number {
  if (!baselinePresent) return 0;
  return Math.max(finalCheckExit(1, fail), strict ? 1 : 0);
}

describe('#781 deleted-out-of-band stack surfaces as drift, not a skip', () => {
  let cwd: string;
  let dir: string;
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-deleted-781-'));
    process.chdir(dir);
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  async function writeBaseline(stack: string, account: string, region: string): Promise<void> {
    const p = baselinePath(stack, account, region);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(
      p,
      JSON.stringify({
        schemaVersion: 2,
        stackName: stack,
        region,
        accountId: account,
        resources: [],
      }),
      'utf8'
    );
  }

  describe('hasBaselineForStack', () => {
    it('is false when no .cdkrd/baselines/ directory exists at all', () => {
      expect(hasBaselineForStack(STACK, REGION)).toBe(false);
    });

    it('is true once a baseline for the stack in this region is present', async () => {
      await writeBaseline(STACK, ACCOUNT, REGION);
      expect(hasBaselineForStack(STACK, REGION)).toBe(true);
    });

    it('matches across ANY account axis in this region (the gone stack account is unknown)', async () => {
      await writeBaseline(STACK, '999988887777', REGION);
      expect(hasBaselineForStack(STACK, REGION)).toBe(true);
    });

    it('#942: does NOT match a baseline recorded in a DIFFERENT region', async () => {
      await writeBaseline(STACK, ACCOUNT, 'us-east-1');
      expect(hasBaselineForStack(STACK, 'eu-west-1')).toBe(false);
      expect(hasBaselineForStack(STACK, 'us-east-1')).toBe(true);
    });

    it('#986: matches a case-differing on-disk baseline (mirrors loadBaseline readFile)', async () => {
      await writeBaseline('mystack', ACCOUNT, REGION);
      expect(hasBaselineForStack('MyStack', REGION)).toBe(true);
    });

    it('#986: matches a baseline whose on-disk name differs only in CASE', async () => {
      await writeBaseline(STACK, ACCOUNT, REGION);
      expect(hasBaselineForStack('mystack', REGION)).toBe(true);
    });

    it('#986: the case-insensitive match still guards against a bare-prefix collision', async () => {
      await writeBaseline('MyStackExtra', ACCOUNT, REGION);
      expect(hasBaselineForStack('mystack', REGION)).toBe(false);
    });

    it('does not match a DIFFERENT stack whose name shares no prefix', async () => {
      await writeBaseline('OtherStack', ACCOUNT, REGION);
      expect(hasBaselineForStack(STACK, REGION)).toBe(false);
    });

    it('#1077: finds the SANITIZED baseline of a Windows-reserved DOS device stack name', async () => {
      await writeBaseline('nul', ACCOUNT, REGION);
      expect(hasBaselineForStack('nul', REGION)).toBe(true);
      expect(hasBaselineForStack('nul', REGION, ACCOUNT)).toBe(true);
      expect(hasBaselineForStack('Con', REGION)).toBe(false);
    });

    it('does not false-match a stack name that is a prefix of a different stack', async () => {
      await writeBaseline('MyStackExtra', ACCOUNT, REGION);
      expect(hasBaselineForStack(STACK, REGION)).toBe(false);
    });

    it('ignores non-baseline files in the directory (e.g. a stray .txt)', async () => {
      const p = baselinePath(STACK, ACCOUNT, REGION);
      await mkdir(dirname(p), { recursive: true });
      await writeFile(join(dirname(p), `${STACK}.note.txt`), 'x', 'utf8');
      expect(hasBaselineForStack(STACK, REGION)).toBe(false);
    });

    const SHARED = '222222222222';
    const PERSONAL = '111111111111';

    it('a SHARED-account baseline does NOT match when checking under the PERSONAL account (#1046)', async () => {
      await writeBaseline(STACK, SHARED, REGION);
      expect(hasBaselineForStack(STACK, REGION, PERSONAL)).toBe(false);
    });

    it('matches when the pinned account IS the baseline account (#1046)', async () => {
      await writeBaseline(STACK, SHARED, REGION);
      expect(hasBaselineForStack(STACK, REGION, SHARED)).toBe(true);
    });

    it('falls back to today wildcard match when the account is UNKNOWN (STS failed, #1046)', async () => {
      await writeBaseline(STACK, SHARED, REGION);
      expect(hasBaselineForStack(STACK, REGION, undefined)).toBe(true);
    });

    it('the account pin is case-insensitive-safe and still region-bounded (#1046)', async () => {
      await writeBaseline(STACK, SHARED, 'eu-west-1');
      expect(hasBaselineForStack(STACK, REGION, SHARED)).toBe(false);
    });
  });

  describe('exit-code contract of the not-deployed catch (#781)', () => {
    it('baseline present + --fail → exit 1 (deleted-out-of-band drift fails)', async () => {
      await writeBaseline(STACK, ACCOUNT, REGION);
      expect(notDeployedExit(hasBaselineForStack(STACK, REGION), true, false)).toBe(1);
    });

    it('baseline present + --strict (no --fail) → exit 1 (missing stack is a coverage gap)', async () => {
      await writeBaseline(STACK, ACCOUNT, REGION);
      expect(notDeployedExit(hasBaselineForStack(STACK, REGION), false, true)).toBe(1);
    });

    it('baseline present, report-only (no --fail/--strict) → exit 0 but still surfaced', async () => {
      await writeBaseline(STACK, ACCOUNT, REGION);
      expect(notDeployedExit(hasBaselineForStack(STACK, REGION), false, false)).toBe(0);
    });

    it('NO baseline (genuinely never deployed) + --fail --strict → exit 0 (benign skip)', () => {
      expect(hasBaselineForStack(STACK, REGION)).toBe(false);
      expect(notDeployedExit(hasBaselineForStack(STACK, REGION), true, true)).toBe(0);
    });
  });
});

describe('#1046 resolveCallerAccount', () => {
  const sts = mockClient(STSClient);
  beforeEach(() => sts.reset());

  it('returns the Account from GetCallerIdentity', async () => {
    sts.on(GetCallerIdentityCommand).resolves({ Account: '111111111111' });
    expect(await resolveCallerAccount('us-east-1')).toBe('111111111111');
  });

  it('returns undefined (wildcard fallback) when STS throws', async () => {
    sts.on(GetCallerIdentityCommand).rejects(new Error('ExpiredToken'));
    expect(await resolveCallerAccount('us-east-1')).toBeUndefined();
  });

  it('returns undefined when GetCallerIdentity has no Account field', async () => {
    sts.on(GetCallerIdentityCommand).resolves({});
    expect(await resolveCallerAccount('us-east-1')).toBeUndefined();
  });
});
