import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { mockClient } from 'aws-sdk-client-mock';
import type { BaselineFile } from '../src/baseline/baseline-file.js';
import type { GatherResult } from '../src/commands/gather.js';
import { revertStack } from '../src/commands/stack-actions.js';
import type { Finding, SchemaInfo } from '../src/types.js';

const EMPTY_SCHEMA = {
  readOnly: new Set<string>(),
  writeOnly: new Set<string>(),
  createOnly: new Set<string>(),
  readOnlyPaths: [],
  writeOnlyPaths: [],
  createOnlyPaths: [],
  defaults: {},
  defaultPaths: {},
} as SchemaInfo;

const keyOf = (f: Finding): string => `${f.logicalId}::${f.path}`;

const changedRecorded = (logicalId: string, path: string, liveValue: unknown): Finding => ({
  tier: 'undeclared',
  logicalId,
  resourceType: 'AWS::IAM::Role',
  path,
  physicalId: `${logicalId}-phys`,
  actual: liveValue,
});

const declaredDriftD = (): Finding => ({
  tier: 'declared',
  logicalId: 'Rd',
  resourceType: 'AWS::IAM::Role',
  path: 'MaxSessionDuration',
  physicalId: 'Rd-phys',
  desired: 3600,
  actual: 7200,
});

const baseline = (): BaselineFile => ({
  schemaVersion: 2,
  stackName: 's',
  region: 'r',
  accountId: '111122223333',
  capturedAt: '2020-01-01T00:00:00Z',
  templateHash: 'h',
  recorded: [
    { logicalId: 'Ra', resourceType: 'AWS::IAM::Role', path: 'Description', value: 'a-recorded' },
    { logicalId: 'Rb', resourceType: 'AWS::IAM::Role', path: 'Description', value: 'b-recorded' },
  ],
  completeResources: ['Ra', 'Rb', 'Rd'],
});

const gathered = (): GatherResult =>
  ({
    desired: {
      stackName: 's',
      region: 'r',
      accountId: '111122223333',
      resources: [
        { logicalId: 'Ra', resourceType: 'AWS::IAM::Role', physicalId: 'Ra-phys', declared: {} },
        { logicalId: 'Rb', resourceType: 'AWS::IAM::Role', physicalId: 'Rb-phys', declared: {} },
        {
          logicalId: 'Rd',
          resourceType: 'AWS::IAM::Role',
          physicalId: 'Rd-phys',
          declared: { MaxSessionDuration: 3600 },
        },
      ],
      rawTemplate: '{}',
      ctx: {
        params: {},
        pseudo: {},
        conditions: {},
        physIds: {},
        liveAttrs: {},
        mappings: {},
        exports: {},
        condCache: new Map(),
      },
    },
    findings: [
      changedRecorded('Ra', 'Description', 'a-live-changed'),
      changedRecorded('Rb', 'Description', 'b-live-changed'),
      declaredDriftD(),
    ],
    schemas: new Map([['AWS::IAM::Role', EMPTY_SCHEMA]]),
    liveByLogical: new Map(),
  }) as GatherResult;

const run = async (selectedFindingKeys?: Set<string>) => {
  const logs: string[] = [];
  const orig = console.log;
  console.log = (s: unknown) => logs.push(String(s));
  try {
    const outcome = await revertStack({
      stackName: 's',
      region: 'r',
      gathered: gathered(),
      baseline: baseline(),
      config: { ignore: [] },
      dryRun: true,
      yes: true,
      removeUnrecorded: true, // Stops restore/removal ops being gated out for an unrelated reason.
      verbose: false,
      interactive: false,
      selectedFindingKeys,
    });
    return { outcome, logs: logs.join('\n') };
  } finally {
    console.log = orig;
  }
};

describe('revertStack #756 — per-finding revert of a SUBSET touches only the selected findings', () => {
  let cfnMock: ReturnType<typeof mockClient>;
  beforeEach(() => {
    cfnMock = mockClient(CloudFormationClient);
    cfnMock
      .on(DescribeStacksCommand)
      .resolves({ Stacks: [{ StackStatus: 'CREATE_COMPLETE' } as never] });
  });
  afterEach(() => cfnMock.restore());

  it('selecting only the declared drift plans ONE op — the SKIPPED recorded drifts (Ra/Rb) are NOT written', async () => {
    const { outcome, logs } = await run(new Set([keyOf(declaredDriftD())]));

    expect(outcome.plannedResources).toBe(1);
    expect(outcome.plannedOps).toBe(1);

    expect(logs).toContain('MaxSessionDuration');
    expect(logs).not.toContain('Ra');
    expect(logs).not.toContain('Rb');
  });

  it('control: WITHOUT selectedFindingKeys (standalone revert) every reconciled drift is planned', async () => {
    const { outcome } = await run(undefined);
    expect(outcome.plannedResources).toBe(3);
    expect(outcome.plannedOps).toBe(3);
  });
});
