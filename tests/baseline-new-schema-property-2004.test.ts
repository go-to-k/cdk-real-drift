// #2004: when AWS adds a property to a type's CloudFormation registry schema and Cloud Control
// starts returning it, every existing baseline on a snapshot-complete resource reported the
// value as confirmed "appeared since record" drift — failing `check --fail` with no change by
// anyone (live: AWS::IAM::Role.MaxSigninSessionDuration and AWS::RDS::DBCluster
// .EnableVPCNetworking). `record` now stamps the schema's top-level property names per type
// (`schemaProperties`); applyBaseline routes an entry-less value whose top-level property is
// absent from the stamp but present in the CURRENT schema to `unrecorded` inventory, flagged
// `newSchemaProperty`.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  applyBaseline,
  type BaselineFile,
  baselinePath,
  buildSchemaProperties,
  loadBaseline,
  NEW_SCHEMA_PROPERTY_NOTE,
  writeBaseline,
  writeBaselineFile,
} from '../src/baseline/baseline-file.js';
import { ignoreApplyBaselineOpts } from '../src/commands/ignore.js';
import { schemaPropertiesByType } from '../src/commands/gather.js';
import { buildStackJson, report, unrecordedPreamble } from '../src/report/report.js';
import { parseSchema } from '../src/schema/schema-strip.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const ROLE = 'AWS::IAM::Role';
const OLD_ROLE_SCHEMA = ['AssumeRolePolicyDocument', 'MaxSessionDuration', 'RoleName'];
const NEW_ROLE_SCHEMA = [...OLD_ROLE_SCHEMA, 'MaxSigninSessionDuration'].sort();

function baseline(overrides: Partial<BaselineFile> = {}): BaselineFile {
  return {
    schemaVersion: 2,
    stackName: 's',
    region: 'r',
    accountId: '111122223333',
    capturedAt: '',
    templateHash: '',
    recorded: [],
    completeResources: ['Role'],
    schemaProperties: { [ROLE]: OLD_ROLE_SCHEMA },
    ...overrides,
  };
}

function undeclared(overrides: Partial<Finding> = {}): Finding {
  return {
    tier: 'undeclared',
    logicalId: 'Role',
    resourceType: ROLE,
    path: 'MaxSigninSessionDuration',
    actual: 3600,
    ...overrides,
  };
}

const CURRENT = { [ROLE]: NEW_ROLE_SCHEMA };

describe('#2004 parseSchema: top-level property names', () => {
  it('lists every top-level property, sorted (readOnly/writeOnly included)', () => {
    const info = parseSchema(
      JSON.stringify({
        properties: { RoleName: {}, Arn: {}, MaxSigninSessionDuration: { type: 'integer' } },
        readOnlyProperties: ['/properties/Arn'],
      })
    );
    expect(info.propertyNames).toEqual(['Arn', 'MaxSigninSessionDuration', 'RoleName']);
  });

  it('a schema with no `properties` block yields an empty list (stamped, not skipped)', () => {
    expect(parseSchema('{}').propertyNames).toEqual([]);
  });
});

describe('#2004 schemaPropertiesByType (gather)', () => {
  const res = (logicalId: string, resourceType: string): DesiredResource =>
    ({ logicalId, resourceType, properties: {} }) as unknown as DesiredResource;
  const schema = (names?: string[]): SchemaInfo =>
    ({ ...parseSchema('{}'), propertyNames: names }) as SchemaInfo;

  it('maps template types to the fetched schema names, skipping unfetched and name-less ones', () => {
    const schemas = new Map<string, SchemaInfo>([
      [ROLE, schema(['A', 'B'])],
      ['AWS::S3::Bucket', schema(undefined)], // a revived corpus schema: never stamped
      ['AWS::SSM::MaintenanceWindowTask', schema(['X'])], // only seen as an added child
    ]);
    const out = schemaPropertiesByType(
      [res('Role', ROLE), res('Bucket', 'AWS::S3::Bucket'), res('Q', 'AWS::SQS::Queue')],
      schemas
    );
    // SQS: DescribeType failed (never cached) -> absent; the child type is not a template type.
    expect(out).toEqual({ [ROLE]: ['A', 'B'] });
  });
});

describe('#2004 applyBaseline: a property AWS added to the schema after record', () => {
  it('routes it to unrecorded inventory with the flag + note (does not fail --fail)', () => {
    const out = applyBaseline([undeclared()], baseline(), { currentSchemaProperties: CURRENT });
    expect(out).toHaveLength(1);
    expect(out[0]!.unrecorded).toBe(true);
    expect(out[0]!.newSchemaProperty).toBe(true);
    expect(out[0]!.note).toBe(NEW_SCHEMA_PROPERTY_NOTE);
    expect(buildStackJson(out, 's').json.drifted).toBe(0);
    expect(buildStackJson(out, 's').code).toBe(0);
  });

  it('appends the note to an existing classify note', () => {
    const out = applyBaseline([undeclared({ note: 'x' })], baseline(), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.note).toBe(`x; ${NEW_SCHEMA_PROPERTY_NOTE}`);
  });

  it('a NESTED value under a new top-level property is the same case', () => {
    const out = applyBaseline(
      [undeclared({ path: 'MaxSigninSessionDuration.Inner', nested: true })],
      baseline(),
      { currentSchemaProperties: CURRENT }
    );
    expect(out[0]!.newSchemaProperty).toBe(true);
  });

  it('a property that WAS in the stamped schema stays confirmed "appeared since record" drift', () => {
    const out = applyBaseline(
      [undeclared({ path: 'MaxSessionDuration', actual: 7200 })],
      baseline(),
      {
        currentSchemaProperties: CURRENT,
      }
    );
    expect(out[0]!.unrecorded).toBeUndefined();
    expect(out[0]!.newSchemaProperty).toBeUndefined();
    expect(out[0]!.note).toBe('appeared since record');
    expect(buildStackJson(out, 's').json.drifted).toBe(1);
  });

  it('a nested path under a stamped property stays drift', () => {
    const out = applyBaseline(
      [undeclared({ path: 'MaxSessionDuration.X', nested: true })],
      baseline(),
      { currentSchemaProperties: CURRENT }
    );
    expect(out[0]!.note).toBe('appeared since record');
  });

  it('a key in NEITHER schema (cdkrd-synthesized / SDK-override reader key) stays drift', () => {
    const out = applyBaseline([undeclared({ path: 'SyntheticReaderKey' })], baseline(), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.note).toBe('appeared since record');
    expect(out[0]!.unrecorded).toBeUndefined();
  });

  it("an old baseline without `schemaProperties` keeps today's behavior", () => {
    const out = applyBaseline([undeclared()], baseline({ schemaProperties: undefined }), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.note).toBe('appeared since record');
  });

  it("a type absent from the stamp keeps today's behavior", () => {
    const out = applyBaseline(
      [undeclared()],
      baseline({ schemaProperties: { 'AWS::S3::Bucket': ['BucketName'] } }),
      { currentSchemaProperties: CURRENT }
    );
    expect(out[0]!.note).toBe('appeared since record');
  });

  it("no current schema (caller omitted it, or DescribeType failed) keeps today's behavior", () => {
    expect(applyBaseline([undeclared()], baseline(), {})[0]!.note).toBe('appeared since record');
    expect(
      applyBaseline([undeclared()], baseline(), { currentSchemaProperties: {} })[0]!.note
    ).toBe('appeared since record');
  });

  it('a NOT-complete resource stays plain unrecorded (no flag)', () => {
    const out = applyBaseline([undeclared()], baseline({ completeResources: [] }), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.unrecorded).toBe(true);
    expect(out[0]!.newSchemaProperty).toBeUndefined();
  });

  it('a REPLACED resource stays plain unrecorded (#674 wins)', () => {
    const out = applyBaseline([undeclared()], baseline({ recordedPhysicalIds: { Role: 'old' } }), {
      currentSchemaProperties: CURRENT,
      physicalIdByLogical: new Map([['Role', 'new']]),
    });
    expect(out[0]!.unrecorded).toBe(true);
    expect(out[0]!.newSchemaProperty).toBeUndefined();
  });

  it('a recorded entry is reconciled as before (unchanged suppressed, changed is drift)', () => {
    const b = baseline({
      recorded: [
        { logicalId: 'Role', resourceType: ROLE, path: 'MaxSigninSessionDuration', value: 3600 },
      ],
    });
    expect(applyBaseline([undeclared()], b, { currentSchemaProperties: CURRENT })).toEqual([]);
    const changed = applyBaseline([undeclared({ actual: 7200 })], b, {
      currentSchemaProperties: CURRENT,
    });
    expect(changed[0]!.desired).toBe(3600);
    expect(changed[0]!.unrecorded).toBeUndefined();
    expect(changed[0]!.newSchemaProperty).toBeUndefined();
  });

  it('declared / added findings pass through untouched', () => {
    const declared: Finding = { ...undeclared(), tier: 'declared', desired: 1 };
    expect(applyBaseline([declared], baseline(), { currentSchemaProperties: CURRENT })).toEqual([
      declared,
    ]);
  });

  it('the ignore verb reconciles with the current schema too', () => {
    const opts = ignoreApplyBaselineOpts({ resources: [], schemaPropertiesByType: CURRENT });
    expect(opts.currentSchemaProperties).toBe(CURRENT);
  });
});

describe('#2004 buildSchemaProperties (record)', () => {
  const prev = baseline();

  it('stamps the full current list when there is no previous stamp for the type', () => {
    expect(
      buildSchemaProperties(
        CURRENT,
        [undeclared()],
        [],
        baseline({ schemaProperties: undefined }),
        ['Role']
      )
    ).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
  });

  it('advances the stamp when the new property was recorded this run', () => {
    const recorded = [
      { logicalId: 'Role', resourceType: ROLE, path: 'MaxSigninSessionDuration', value: 3600 },
    ];
    expect(buildSchemaProperties(CURRENT, [undeclared()], recorded, prev, ['Role'])).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    });
  });

  it('advances the stamp when no resource has a value there (absent live = unset)', () => {
    expect(buildSchemaProperties(CURRENT, [], [], prev, ['Role'])).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    });
  });

  it('keeps a DECLINED new property out of the stamp (it must not turn into drift)', () => {
    const out = buildSchemaProperties(CURRENT, [undeclared()], [], prev, ['Role']);
    expect(out.schemaProperties?.[ROLE]).toEqual(OLD_ROLE_SCHEMA);
  });

  it('keeps an IGNORED-and-unrecorded new property out of the stamp', () => {
    const ignored: Finding = { ...undeclared(), tier: 'ignored', ignoredFrom: 'undeclared' };
    const out = buildSchemaProperties(CURRENT, [ignored], [], prev, ['Role']);
    expect(out.schemaProperties?.[ROLE]).toEqual(OLD_ROLE_SCHEMA);
  });

  it('keeps new names out while a resource of the type was unobserved (skipped / genuine readGap)', () => {
    const skipped: Finding = { tier: 'skipped', logicalId: 'Role2', resourceType: ROLE, path: '' };
    expect(
      buildSchemaProperties(CURRENT, [skipped], [], prev, ['Role', 'Role2']).schemaProperties?.[
        ROLE
      ]
    ).toEqual(OLD_ROLE_SCHEMA);
    const gap: Finding = { tier: 'readGap', logicalId: 'Role2', resourceType: ROLE, path: 'P' };
    expect(
      buildSchemaProperties(CURRENT, [gap], [], prev, ['Role', 'Role2']).schemaProperties?.[ROLE]
    ).toEqual(OLD_ROLE_SCHEMA);
    // a write-only readGap is not an unread model (#1582) — the stamp advances
    const wo: Finding = { ...gap, writeOnly: true };
    expect(
      buildSchemaProperties(CURRENT, [wo], [], prev, ['Role', 'Role2']).schemaProperties?.[ROLE]
    ).toEqual(NEW_ROLE_SCHEMA);
  });

  it('a stamped name is never removed because its value went unrecorded', () => {
    const f = undeclared({ path: 'MaxSessionDuration', actual: 7200 });
    expect(
      buildSchemaProperties(CURRENT, [f], [], prev, ['Role']).schemaProperties?.[ROLE]
    ).toEqual(NEW_ROLE_SCHEMA);
  });

  it('carries the previous stamp for a type not fetched this run, and prunes departed types', () => {
    const p = baseline({
      schemaProperties: {
        [ROLE]: OLD_ROLE_SCHEMA,
        'AWS::SQS::Queue': ['QueueName'],
        'AWS::Gone::T': ['X'],
      },
    });
    const skippedQueue: Finding = {
      tier: 'skipped',
      logicalId: 'Q',
      resourceType: 'AWS::SQS::Queue',
      path: '',
      note: 'schema unavailable (DescribeType failed) — coverage incomplete',
    };
    expect(buildSchemaProperties(CURRENT, [skippedQueue], [], p, ['Role', 'Q'])).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA, 'AWS::SQS::Queue': ['QueueName'] },
    });
  });

  it('with nothing known writes no field (old-shaped files stay byte-identical)', () => {
    expect(buildSchemaProperties(undefined, [], [], undefined, [])).toEqual({});
    expect(buildSchemaProperties({}, [], [], undefined, [])).toEqual({});
  });
});

describe('#2004 baseline file round trip + validation', () => {
  let cwd: string;
  let dir: string;
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-baseline-2004-'));
    process.chdir(dir);
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  it('writes a sorted, de-duplicated stamp that loads back', async () => {
    await writeBaselineFile(
      baseline({ schemaProperties: { 'AWS::Z::Z': ['b', 'a', 'a'], [ROLE]: ['RoleName'] } })
    );
    const raw = JSON.parse(await readFile(baselinePath('s', '111122223333', 'r'), 'utf8'));
    expect(Object.keys(raw.schemaProperties)).toEqual([ROLE, 'AWS::Z::Z']);
    expect(raw.schemaProperties['AWS::Z::Z']).toEqual(['a', 'b']);
    const loaded = await loadBaseline('s', '111122223333', 'r');
    expect(loaded?.schemaProperties).toEqual(raw.schemaProperties);
  });

  it('omits an empty stamp', async () => {
    await writeBaselineFile(baseline({ schemaProperties: {} }));
    const raw = JSON.parse(await readFile(baselinePath('s', '111122223333', 'r'), 'utf8'));
    expect('schemaProperties' in raw).toBe(false);
  });

  it.each([
    [['x'], /`schemaProperties` must be an object/],
    ['x', /`schemaProperties` must be an object/],
    [{ [ROLE]: 'RoleName' }, /"AWS::IAM::Role" must map to an array of strings/],
    [{ [ROLE]: ['RoleName', 3] }, /"AWS::IAM::Role"\[1\] must be a string/],
  ])('rejects a malformed stamp %j', async (value, msg) => {
    await writeBaselineFile(baseline());
    const p = baselinePath('s', '111122223333', 'r');
    const raw = JSON.parse(await readFile(p, 'utf8'));
    raw.schemaProperties = value;
    const { writeFile } = await import('node:fs/promises');
    await writeFile(p, JSON.stringify(raw), 'utf8');
    await expect(loadBaseline('s', '111122223333', 'r')).rejects.toThrow(msg);
  });

  it('lifecycle: new-schema inventory -> record pins entry + stamp -> a later change is drift', async () => {
    const prior = baseline();
    // check: the new property is inventory
    expect(
      applyBaseline([undeclared()], prior, { currentSchemaProperties: CURRENT })[0]!
        .newSchemaProperty
    ).toBe(true);
    // record (default: every undeclared value) writes the entry and advances the stamp
    await writeBaseline('s', 'r', '111122223333', [undeclared()], '{}', undefined, {
      allLogicalIds: ['Role'],
      previous: prior,
      schemaProperties: CURRENT,
    });
    const next = await loadBaseline('s', '111122223333', 'r');
    expect(next?.schemaProperties?.[ROLE]).toEqual(NEW_ROLE_SCHEMA);
    expect(next?.completeResources).toEqual(['Role']);
    // unchanged -> suppressed; changed out of band -> drift
    expect(applyBaseline([undeclared()], next, { currentSchemaProperties: CURRENT })).toEqual([]);
    const changed = applyBaseline([undeclared({ actual: 7200 })], next, {
      currentSchemaProperties: CURRENT,
    });
    expect(changed[0]!.unrecorded).toBeUndefined();
    expect(changed[0]!.desired).toBe(3600);
  });

  it('lifecycle: a record that DECLINES the value keeps it inventory on the next check', async () => {
    const prior = baseline();
    await writeBaseline('s', 'r', '111122223333', [undeclared()], '{}', [], {
      allLogicalIds: ['Role'],
      previous: prior,
      schemaProperties: CURRENT,
    });
    const next = await loadBaseline('s', '111122223333', 'r');
    const out = applyBaseline([undeclared()], next, { currentSchemaProperties: CURRENT });
    expect(out[0]!.newSchemaProperty).toBe(true);
    expect(out[0]!.unrecorded).toBe(true);
  });
});

describe('#2004 text report', () => {
  const lines = (findings: Finding[]): string => {
    const out: string[] = [];
    const code = report(findings, 's (r)', { log: (s: string) => out.push(s), hasBaseline: true });
    return `${code}\n${out.join('\n')}`;
  };

  it('renders the note and the schema-specific preamble, exit 0', () => {
    const out = applyBaseline([undeclared()], baseline(), { currentSchemaProperties: CURRENT });
    const text = lines(out);
    expect(text.startsWith('0\n')).toBe(true);
    expect(text).toContain(NEW_SCHEMA_PROPERTY_NOTE);
    expect(text).toContain('AWS added these properties to the resource schema');
    expect(text).not.toContain("record couldn't fully snapshot");
  });

  it('preamble variants: no baseline, only snapshot-gap, mixed', () => {
    const plain = undeclared({ unrecorded: true });
    const schema = undeclared({ unrecorded: true, newSchemaProperty: true });
    expect(unrecordedPreamble([schema], false)).toMatch(/^No baseline yet/);
    expect(unrecordedPreamble([plain], true)).toMatch(/couldn't fully snapshot/);
    const mixed = unrecordedPreamble([plain, schema], true);
    expect(mixed).toMatch(/couldn't fully snapshot/);
    expect(mixed).toMatch(/new schema property since record/);
  });
});
