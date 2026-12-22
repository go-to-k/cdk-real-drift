import { describe, expect, it } from 'vite-plus/test';
import {
  applyIgnores,
  type CdkrdConfig,
  type IgnoreScope,
  ignoreRuleFor,
} from '../src/config/config-file.js';
import type { Finding } from '../src/types.js';

const cfg = (ignore: CdkrdConfig['ignore']): CdkrdConfig => ({ ignore });
const sc = (stackName: string, accountId: string, region: string): IgnoreScope => ({
  stackName,
  accountId,
  region,
});

const finding = (): Finding => ({
  tier: 'declared',
  logicalId: 'ApiRole1234ABCD',
  constructPath: 'DevStack/ApiRole',
  resourceType: 'AWS::IAM::Role',
  path: 'Policies',
  desired: [{}],
  actual: [{ extra: true }],
});

describe('ignoreRuleFor stamps the current identity scope (issue #757)', () => {
  it('returns a rule carrying stack, account, and region — not just path', () => {
    const rule = ignoreRuleFor(finding(), 'DevStack', '111111111111', 'us-east-1');
    expect(rule).toEqual({
      path: 'ApiRole.Policies',
      stack: 'DevStack',
      account: '111111111111',
      region: 'us-east-1',
    });
  });

  it('omits a scope field that is genuinely unavailable (empty string), never writes stack: ""', () => {
    expect(ignoreRuleFor(finding(), 'DevStack')).toEqual({
      path: 'ApiRole.Policies',
      stack: 'DevStack',
    });
    expect(ignoreRuleFor(finding())).toEqual({ path: 'DevStack/ApiRole.Policies' });
  });
});

describe('the scoped rule no longer leaks across stacks/accounts/regions (issue #757)', () => {
  it('re-tags the SAME-identity finding but NOT a twin on a different stack/account/region', () => {
    const rule = ignoreRuleFor(finding(), 'DevStack', '111111111111', 'us-east-1');
    const config = cfg([rule]);

    expect(
      applyIgnores([finding()], sc('DevStack', '111111111111', 'us-east-1'), config)[0]?.tier
    ).toBe('ignored');

    expect(
      applyIgnores([finding()], sc('ProdStack', '111111111111', 'us-east-1'), config)[0]?.tier
    ).toBe('declared');

    expect(
      applyIgnores([finding()], sc('DevStack', '222222222222', 'us-east-1'), config)[0]?.tier
    ).toBe('declared');

    expect(
      applyIgnores([finding()], sc('DevStack', '111111111111', 'eu-west-1'), config)[0]?.tier
    ).toBe('declared');
  });
});
