// #2004 wiring: every applyBaseline caller passes the CURRENT schema (check, revert, the
// interactive re-reconcile; ignore is covered in baseline-new-schema-property-2004.test.ts),
// `record` writes the stamp, gather stamps only successfully fetched schemas, and the
// --json / picker surfaces carry the flag.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CloudControlClient, GetResourceCommand } from '@aws-sdk/client-cloudcontrol';
import {
  CloudFormationClient,
  DescribeStacksCommand,
  DescribeTypeCommand,
  GetTemplateCommand,
  ListStackResourcesCommand,
} from '@aws-sdk/client-cloudformation';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  type BaselineFile,
  baselinePath,
  NEW_SCHEMA_PROPERTY_NOTE,
  writeBaselineFile,
} from '../src/baseline/baseline-file.js';
import { checkApplyBaselineOpts } from '../src/commands/check.js';
import { gatherFindings } from '../src/commands/gather.js';
import {
  baselineOpts as interactiveBaselineOpts,
  unrecordedMenuReason,
  pickerLabel,
  resolveMenuMessage,
} from '../src/commands/interactive-resolve.js';
import { recordStack, revertBaselineOpts, revertStack } from '../src/commands/stack-actions.js';
import type { GatherResult } from '../src/commands/gather.js';
import type { Desired } from '../src/desired/template-adapter.js';
import { buildStackJson } from '../src/report/report.js';
import type { Finding } from '../src/types.js';

const ROLE = 'AWS::IAM::Role';
const SCHEMA = { [ROLE]: ['MaxSigninSessionDuration', 'RoleName'] };

function desired(extra: Partial<Desired> = {}): Desired {
  return {
    stackName: 'Wire2004',
    region: 'wire-2004-region',
    accountId: '999988887777',
    resources: [{ logicalId: 'Role', resourceType: ROLE, declared: {} }],
    rawTemplate: '{}',
    ctx: {},
    schemaPropertiesByType: SCHEMA,
    ...extra,
  } as unknown as Desired;
}

const flagged: Finding = {
  tier: 'undeclared',
  logicalId: 'Role',
  resourceType: ROLE,
  path: 'MaxSigninSessionDuration',
  actual: 3600,
  unrecorded: true,
  newSchemaProperty: true,
  note: NEW_SCHEMA_PROPERTY_NOTE,
};

describe('#2004 applyBaseline option wiring', () => {
  it('check, revert and the interactive re-reconcile pass the current schema', () => {
    const d = desired();
    expect(checkApplyBaselineOpts(d).currentSchemaProperties).toBe(SCHEMA);
    expect(revertBaselineOpts(d).currentSchemaProperties).toBe(SCHEMA);
    expect(interactiveBaselineOpts({ desired: d }).currentSchemaProperties).toBe(SCHEMA);
  });
});

describe('#2004 record writes the stamp (recordStack -> writeBaseline)', () => {
  let cwd: string;
  let dir: string;
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-wire-2004-'));
    process.chdir(dir);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  it('stamps desired.schemaPropertiesByType and prunes a type that left the template', async () => {
    const d = desired({ schemaPropertyPathsByType: { [ROLE]: ['Policies.*.PolicyName'] } });
    await writeBaselineFile({
      schemaVersion: 2,
      stackName: d.stackName,
      region: d.region,
      accountId: d.accountId,
      capturedAt: '',
      templateHash: '',
      recorded: [],
      completeResources: ['Role'],
      schemaProperties: { [ROLE]: ['RoleName'], 'AWS::Gone::T': ['X'] },
    });
    const res = await recordStack({
      stackName: d.stackName,
      region: d.region,
      desired: d,
      findings: [{ ...flagged, unrecorded: undefined, newSchemaProperty: undefined }],
      yes: true,
      interactive: false,
    });
    expect(res.wrote).toBe(true);
    const raw = JSON.parse(
      await readFile(baselinePath(d.stackName, d.accountId, d.region), 'utf8')
    );
    expect(raw.schemaProperties).toEqual({ [ROLE]: ['MaxSigninSessionDuration', 'RoleName'] });
    expect(raw.schemaPropertiesPending).toBeUndefined();
    expect(raw.schemaPropertyPaths).toEqual({ [ROLE]: ['Policies.*.PolicyName'] });
  });
});

describe('#2004 gather stamps only successfully fetched schemas', () => {
  const OK = 'AWS::Test2004::Ok';
  const FAIL = 'AWS::Test2004::Fail';
  const EMPTY_BODY = 'AWS::Test2004::EmptyBody';
  const ids: [string, string][] = [
    ['Ok1', OK],
    ['Fail1', FAIL],
    ['Empty1', EMPTY_BODY],
  ];

  it('DescribeType failure and a missing Schema body leave the type unstamped', async () => {
    const cfn = mockClient(CloudFormationClient);
    cfn.on(GetTemplateCommand).resolves({
      TemplateBody: JSON.stringify({
        Resources: Object.fromEntries(
          ids.map(([id, type]) => [id, { Type: type, Properties: { Name: id } }])
        ),
      }),
    });
    cfn.on(ListStackResourcesCommand).resolves({
      StackResourceSummaries: ids.map(([id, type]) => ({
        LogicalResourceId: id,
        PhysicalResourceId: `${id}-phys`,
        ResourceType: type,
        LastUpdatedTimestamp: new Date(0),
        ResourceStatus: 'CREATE_COMPLETE' as const,
      })),
    });
    cfn.on(DescribeStacksCommand).resolves({
      Stacks: [
        {
          StackId: 'arn:aws:cloudformation:us-east-1:111122223333:stack/S/x',
          StackName: 'S',
          CreationTime: new Date(0),
          StackStatus: 'CREATE_COMPLETE',
          Parameters: [],
        },
      ],
    });
    cfn.on(DescribeTypeCommand, { TypeName: OK }).resolves({
      Schema: JSON.stringify({
        properties: {
          Name: { type: 'string' },
          Extra: { type: 'object', properties: { Sub: {} } },
        },
      }),
    });
    cfn.on(DescribeTypeCommand, { TypeName: FAIL }).rejects(new Error('ThrottlingException'));
    cfn.on(DescribeTypeCommand, { TypeName: EMPTY_BODY }).resolves({});
    const cc = mockClient(CloudControlClient);
    cc.on(GetResourceCommand).callsFake((input: { Identifier: string }) =>
      Promise.resolve({
        ResourceDescription: {
          Identifier: input.Identifier,
          Properties: JSON.stringify({ Name: String(input.Identifier).replace('-phys', '') }),
        },
      })
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { desired: d } = await gatherFindings('S', 'us-east-1');
    expect(d.schemaPropertiesByType).toEqual({ [OK]: ['Extra', 'Name'] });
    expect(d.schemaPropertyPathsByType).toEqual({ [OK]: ['Extra.Sub'] });
    // own model read + classified: the DescribeType-failed resource is not (#2004 I3)
    expect(d.modelReadLogicalIds).toEqual(['Ok1', 'Empty1']);
    vi.restoreAllMocks();
    cfn.restore();
    cc.restore();
  });
});

describe('#2004 output surfaces', () => {
  it('--json carries newSchemaProperty and does not count it as drift', () => {
    const { json, code } = buildStackJson([flagged], 's');
    expect(json.findings[0]!.newSchemaProperty).toBe(true);
    expect(json.drifted).toBe(0);
    expect(code).toBe(0);
  });

  it('the interactive picker row is tagged, and the menu does not claim "no baseline yet"', () => {
    expect(pickerLabel(flagged)).toContain(' · unrecorded · new schema property');
    expect(unrecordedMenuReason({}, [flagged])).toBe('new-schema');
    expect(unrecordedMenuReason(undefined, [flagged])).toBe('no-baseline');
    const plain = { ...flagged, newSchemaProperty: undefined };
    expect(unrecordedMenuReason({}, [flagged, plain])).toBe('not-in-baseline');
    expect(resolveMenuMessage('S', 'r', 0, false, '', 'not-in-baseline')).not.toContain(
      'no baseline yet'
    );
    const msg = resolveMenuMessage('S', 'r', 0, false, '', 'new-schema');
    expect(msg).toContain('properties AWS added to the resource schema, not yet recorded');
    expect(msg).not.toContain('no baseline yet');
  });
});

describe('#2004 revertStack reconciles with the current schema (call-site guard)', () => {
  it('a new-schema value is not planned as a removal of appeared drift', async () => {
    const cfn = mockClient(CloudFormationClient);
    cfn
      .on(DescribeStacksCommand)
      .resolves({ Stacks: [{ StackStatus: 'CREATE_COMPLETE' } as never] });
    const d = desired({
      resources: [{ logicalId: 'Role', resourceType: ROLE, physicalId: 'Role-phys', declared: {} }],
    } as Partial<Desired>);
    const b: BaselineFile = {
      schemaVersion: 2,
      stackName: d.stackName,
      region: d.region,
      accountId: d.accountId,
      capturedAt: '',
      templateHash: '',
      recorded: [],
      completeResources: ['Role'],
      schemaProperties: { [ROLE]: ['RoleName'] },
    };
    const logs: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((m?: unknown) => logs.push(String(m)));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const outcome = await revertStack({
        stackName: d.stackName,
        region: d.region,
        gathered: {
          desired: d,
          findings: [
            {
              ...flagged,
              unrecorded: undefined,
              newSchemaProperty: undefined,
              note: undefined,
              physicalId: 'Role-phys',
            } as Finding,
          ],
          schemas: new Map(),
          liveByLogical: new Map(),
        } as unknown as GatherResult,
        baseline: b,
        config: { ignore: [] } as never,
        dryRun: true,
        yes: true,
        removeUnrecorded: false,
        verbose: false,
        interactive: false,
      });
      // reconciled as unrecorded inventory -> nothing to revert without --remove-unrecorded
      expect(outcome.plannedOps ?? 0).toBe(0);
    } finally {
      vi.restoreAllMocks();
      cfn.restore();
    }
  });
});
