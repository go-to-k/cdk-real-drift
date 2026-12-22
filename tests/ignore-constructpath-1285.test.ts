import { describe, expect, it } from 'vite-plus/test';
import { applyBaseline, type BaselineFile } from '../src/baseline/baseline-file.js';
import { ignoreApplyBaselineOpts } from '../src/commands/ignore.js';
import { applyIgnores, ignoreRuleFor } from '../src/config/config-file.js';
import type { DesiredResource, Finding } from '../src/types.js';

const STACK = 'MyStack';
const ACCOUNT = '111122223333';
const REGION = 'us-east-1';
const LOGICAL = 'Bucket';
const CONSTRUCT_PATH = `${STACK}/Bucket/Resource`;

const RESOURCES: DesiredResource[] = [
  {
    logicalId: LOGICAL,
    resourceType: 'AWS::S3::Bucket',
    physicalId: 'my-bucket',
    constructPath: CONSTRUCT_PATH,
    declared: {},
  },
];

const desired: Pick<import('../src/desired/template-adapter.js').Desired, 'resources'> = {
  resources: RESOURCES,
};

function baselineWithRecordedEntry(): BaselineFile {
  return {
    schemaVersion: 1,
    stackName: STACK,
    region: REGION,
    accountId: ACCOUNT,
    capturedAt: '',
    templateHash: '',
    recorded: [
      {
        logicalId: LOGICAL,
        resourceType: 'AWS::S3::Bucket',
        path: 'AccelerateConfiguration',
        value: { AccelerationStatus: 'Enabled' },
      },
    ],
  };
}

const LIVE_FINDINGS: Finding[] = [];

describe('#1285: ignore verb applyBaseline opts include constructPathByLogical', () => {
  it('ignoreApplyBaselineOpts populates constructPathByLogical from desired.resources', () => {
    const opts = ignoreApplyBaselineOpts(desired);
    expect(opts.constructPathByLogical?.get(LOGICAL)).toBe(CONSTRUCT_PATH);
  });

  it('the synthetic "removed since record" finding carries the constructPath under the verb opts', () => {
    const out = applyBaseline(
      LIVE_FINDINGS,
      baselineWithRecordedEntry(),
      ignoreApplyBaselineOpts(desired)
    );
    expect(out).toHaveLength(1);
    expect(out[0]!.note).toBe('baseline value removed since record');
    expect(out[0]!.constructPath).toBe(CONSTRUCT_PATH);
  });

  it('a constructPath-form ignore rule re-tags the finding to `ignored` (no re-offer / no duplicate rule)', () => {
    const rule = ignoreRuleFor(
      {
        tier: 'undeclared',
        logicalId: LOGICAL,
        resourceType: 'AWS::S3::Bucket',
        path: 'AccelerateConfiguration',
        constructPath: CONSTRUCT_PATH,
        desired: { AccelerationStatus: 'Enabled' },
        actual: undefined,
      },
      STACK,
      ACCOUNT,
      REGION
    );
    expect(rule.path).toBe('Bucket/Resource.AccelerateConfiguration');

    const config = { ignore: [rule] };
    const scope = { stackName: STACK, accountId: ACCOUNT, region: REGION };

    const reconciled = applyIgnores(
      applyBaseline(LIVE_FINDINGS, baselineWithRecordedEntry(), ignoreApplyBaselineOpts(desired)),
      scope,
      config
    );
    expect(reconciled).toHaveLength(1);
    expect(reconciled[0]!.tier).toBe('ignored');
  });
});
