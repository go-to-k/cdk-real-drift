import { GetParametersCommand, SSMClient } from '@aws-sdk/client-ssm';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { getCrossRegionExports } from '../src/desired/template-adapter.js';

const REGION = 'eu-central-1';
const CERT_A = '/cdk/exports/CertA';
const CERT_B = '/cdk/exports/CertB';
const ARN_A = 'arn:aws:acm:us-east-1:444455556666:certificate/aaaa';
const ARN_B = 'arn:aws:acm:us-east-1:444455556666:certificate/bbbb';

// Unique account id per test: the module-level cache is keyed account:region.
let acctSeq = 0;
function freshAccount(): string {
  acctSeq += 1;
  return String(100000000000 + acctSeq);
}

function ssmServing(available: Record<string, string>) {
  const stub = mockClient(SSMClient);
  stub.on(GetParametersCommand).callsFake((input: { Names?: string[] }) => {
    const names = input.Names ?? [];
    return {
      Parameters: names
        .filter((n) => n in available)
        .map((n) => ({ Name: n, Value: available[n] })),
      InvalidParameters: names.filter((n) => !(n in available)),
    };
  });
  return stub;
}

describe('getCrossRegionExports — per-name merge across same-region stacks (#1282)', () => {
  beforeEach(() => {
    acctSeq += 1000;
  });

  it('a second stack’s DISTINCT export name on the same account:region is fetched and merged', async () => {
    const acct = freshAccount();
    const stub = ssmServing({ [CERT_A]: ARN_A, [CERT_B]: ARN_B });
    const ssm = stub as unknown as SSMClient;

    const a = await getCrossRegionExports(ssm, acct, REGION, [CERT_A]);
    expect(a[CERT_A]).toBe(ARN_A);

    const b = await getCrossRegionExports(ssm, acct, REGION, [CERT_B]);
    expect(b[CERT_B]).toBe(ARN_B);
    expect(b[CERT_A]).toBe(ARN_A);
    const requested = stub
      .commandCalls(GetParametersCommand)
      .flatMap((c) => c.args[0].input.Names ?? []);
    expect(requested).toContain(CERT_B);
  });

  it('does NOT re-request a name already requested for the key (tombstone → cache hit)', async () => {
    const acct = freshAccount();
    const stub = ssmServing({ [CERT_A]: ARN_A });
    const ssm = stub as unknown as SSMClient;

    await getCrossRegionExports(ssm, acct, REGION, [CERT_A]);
    const before = stub.commandCalls(GetParametersCommand).length;
    const again = await getCrossRegionExports(ssm, acct, REGION, [CERT_A]);
    const after = stub.commandCalls(GetParametersCommand).length;

    expect(again[CERT_A]).toBe(ARN_A);
    expect(after).toBe(before);
  });

  it('a first stack whose parameter is MISSING does not starve a later stack (no {} poison)', async () => {
    const acct = freshAccount();
    const ssm = ssmServing({ [CERT_B]: ARN_B }) as unknown as SSMClient;

    const a = await getCrossRegionExports(ssm, acct, REGION, [CERT_A]);
    expect(a[CERT_A]).toBeUndefined();

    const b = await getCrossRegionExports(ssm, acct, REGION, [CERT_B]);
    expect(b[CERT_B]).toBe(ARN_B);
  });

  it('a throw mid-fetch leaves the cache UNTOUCHED — the name is retried, not poisoned', async () => {
    const acct = freshAccount();
    const stub = mockClient(SSMClient);
    let calls = 0;
    stub.on(GetParametersCommand).callsFake((input: { Names?: string[] }) => {
      calls += 1;
      if (calls === 1) return Promise.reject(new Error('AccessDenied'));
      return Promise.resolve({
        Parameters: (input.Names ?? []).map((n) => ({ Name: n, Value: ARN_A })),
        InvalidParameters: [],
      });
    });
    const ssm = stub as unknown as SSMClient;

    await expect(getCrossRegionExports(ssm, acct, REGION, [CERT_A])).rejects.toThrow(
      'AccessDenied'
    );
    const retry = await getCrossRegionExports(ssm, acct, REGION, [CERT_A]);
    expect(retry[CERT_A]).toBe(ARN_A);
  });
});
