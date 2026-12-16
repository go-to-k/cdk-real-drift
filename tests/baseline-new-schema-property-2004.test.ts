// #2004: when AWS adds a property to a type's CloudFormation registry schema and Cloud Control
// starts returning it, every existing baseline on a snapshot-complete resource reported the
// value as confirmed "appeared since record" drift — failing `check --fail` with no change by
// anyone (live: AWS::IAM::Role.MaxSigninSessionDuration and AWS::RDS::DBCluster
// .EnableVPCNetworking). `record` now stamps the schema's top-level property names per type
// (`schemaProperties`); applyBaseline routes an entry-less value whose top-level property is
// absent from the stamp but present in the CURRENT schema to `unrecorded` inventory, flagged
// `newSchemaProperty`.
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  applyBaseline,
  type BaselineFile,
  baselinePath,
  buildSchemaProperties,
  loadBaseline,
  NEW_SCHEMA_PROPERTY_NOTE,
  type RecordedEntry,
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

  it('a missing / empty Schema body (parsed as `{}`) is NOT a fetch: no names, never stamped', () => {
    expect(parseSchema('{}').propertyNames).toBeUndefined();
    expect(parseSchema(JSON.stringify({ properties: {} })).propertyNames).toEqual([]);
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

describe('#2004 buildSchemaProperties (record): the stamp advances unconditionally', () => {
  const TYPES = new Map([
    ['Role', ROLE],
    ['Role2', ROLE],
  ]);

  it('stamps the full current list when there is no previous stamp for the type', () => {
    expect(
      buildSchemaProperties(CURRENT, baseline({ schemaProperties: undefined }), {
        typeByLogical: TYPES,
      })
    ).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
  });

  it('advances to the union whatever was recorded, and never writes a pending map', () => {
    const p = baseline({ schemaPropertiesPending: { Role: ['MaxSigninSessionDuration'] } });
    expect(buildSchemaProperties(CURRENT, p, { typeByLogical: TYPES })).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    });
  });

  it('R3: types named like Object.prototype members never crash or match', () => {
    const p = baseline({ completeResources: ['constructor', 'toString'] });
    const types = new Map([
      ['constructor', ROLE],
      ['toString', 'hasOwnProperty'],
    ]);
    expect(() => buildSchemaProperties(CURRENT, p, { typeByLogical: types })).not.toThrow();
    const out = applyBaseline(
      [
        undeclared({ logicalId: 'constructor', path: 'MaxSessionDuration' }),
        undeclared({ logicalId: 'toString', resourceType: 'toString', path: 'X' }),
      ],
      p,
      { currentSchemaProperties: CURRENT }
    );
    expect(out[0]!.note).toBe('appeared since record');
    expect(out[1]!.note).toBe('appeared since record');
  });

  it('schema shrink -> restore: a stamped name never leaves the stamp (C2)', () => {
    const p = baseline({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
    const shrunk = buildSchemaProperties({ [ROLE]: OLD_ROLE_SCHEMA }, p, { typeByLogical: TYPES });
    expect(shrunk.schemaProperties?.[ROLE]).toEqual(NEW_ROLE_SCHEMA);
    const restored = buildSchemaProperties(CURRENT, baseline(shrunk), { typeByLogical: TYPES });
    expect(restored).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
    // ...so a later change to that known property is still confirmed drift
    const out = applyBaseline([undeclared()], baseline(restored), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.note).toBe('appeared since record');
  });

  it('a type not fetched this run keeps its stamp; departed types are pruned', () => {
    const p = baseline({
      schemaProperties: {
        [ROLE]: OLD_ROLE_SCHEMA,
        'AWS::SQS::Queue': ['QueueName'],
        'AWS::Gone::T': ['X'],
      },
    });
    expect(
      buildSchemaProperties(CURRENT, p, {
        typeByLogical: new Map([
          ['Role', ROLE],
          ['Q', 'AWS::SQS::Queue'],
        ]),
      })
    ).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA, 'AWS::SQS::Queue': ['QueueName'] },
    });
    // without the template map nothing is pruned
    expect(Object.keys(buildSchemaProperties(CURRENT, p).schemaProperties ?? {}).sort()).toEqual(
      [ROLE, 'AWS::Gone::T', 'AWS::SQS::Queue'].sort()
    );
  });

  it('with nothing known writes no field (old-shaped files stay byte-identical)', () => {
    expect(buildSchemaProperties(undefined, undefined)).toEqual({});
    expect(buildSchemaProperties({}, undefined, { typeByLogical: new Map() })).toEqual({});
  });
});

describe('#2004 compat: a 0.32.0 `schemaPropertiesPending` entry', () => {
  const b = baseline({
    completeResources: ['Role', 'Role2'],
    schemaProperties: { [ROLE]: [...NEW_ROLE_SCHEMA, 'P'] },
    schemaPropertiesPending: { Role2: ['MaxSigninSessionDuration', 'P[Key=x].A'] },
  });
  const opts = { currentSchemaProperties: { [ROLE]: [...NEW_ROLE_SCHEMA, 'P'] } };

  it('keeps that exact value inventory on that resource, and its sibling resource is drift', () => {
    const [sibling, pending] = applyBaseline(
      [undeclared(), undeclared({ logicalId: 'Role2' })],
      b,
      opts
    );
    expect(sibling!.note).toBe('appeared since record');
    expect(sibling!.unrecorded).toBeUndefined();
    expect(pending!.newSchemaProperty).toBe(true);
    expect(pending!.unrecorded).toBe(true);
  });

  it('matches a descendant, never a sibling element (no `*` matching)', () => {
    const out = applyBaseline(
      [
        undeclared({ logicalId: 'Role2', path: 'P[Key=x].A.Deep' }),
        undeclared({ logicalId: 'Role2', path: 'P[Key=y].A' }),
      ],
      baseline({ ...b, schemaPropertiesPending: { Role2: ['P[Key=x].A', 'P.*.A'] } }),
      opts
    );
    expect(out[0]!.newSchemaProperty).toBe(true);
    expect(out[1]!.note).toBe('appeared since record');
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
    await writeFile(p, JSON.stringify(raw), 'utf8');
    await expect(loadBaseline('s', '111122223333', 'r')).rejects.toThrow(msg);
  });

  it.each([
    [['x'], /`schemaPropertiesPending` must be an object mapping logicalId/],
    [{ Role: 'X' }, /`schemaPropertiesPending`: "Role" must map to an array of strings/],
  ])('rejects a malformed pending map %j', async (value, msg) => {
    await writeBaselineFile(baseline());
    const p = baselinePath('s', '111122223333', 'r');
    const raw = JSON.parse(await readFile(p, 'utf8'));
    raw.schemaPropertiesPending = value;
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

  const TWO = new Map([
    ['A', ROLE],
    ['B', ROLE],
  ]);
  const twoPrior = (): BaselineFile => baseline({ completeResources: ['A', 'B'] });

  it('unread model at record: A at its default, B skipped -> both are drift next check', async () => {
    // record: A reads the new property at its AWS default (atDefault, folded, nothing to
    // record); B could not be read this run.
    const findings: Finding[] = [
      { ...undeclared({ logicalId: 'A' }), tier: 'atDefault' },
      { tier: 'skipped', logicalId: 'B', resourceType: ROLE, path: '' },
    ];
    await writeBaseline('s', 'r', '111122223333', findings, '{}', [], {
      allLogicalIds: ['A', 'B'],
      previous: twoPrior(),
      schemaProperties: CURRENT,
      templateTypeByLogical: TWO,
    });
    const next = await loadBaseline('s', '111122223333', 'r');
    expect(next?.schemaProperties?.[ROLE]).toEqual(NEW_ROLE_SCHEMA);
    expect(next?.schemaPropertiesPending).toBeUndefined();
    // later: A changed away from the default out of band -> confirmed drift (fails --fail)
    const [a] = applyBaseline([undeclared({ logicalId: 'A', actual: 7200 })], next, {
      currentSchemaProperties: CURRENT,
    });
    expect(a!.unrecorded).toBeUndefined();
    expect(a!.note).toBe('appeared since record');
    expect(buildStackJson([a!], 's').code).toBe(1);
    // ...and B, never read when the stamp advanced, is "appeared since record" too: the
    // accepted cost of the unconditional stamp (the safe direction)
    const [bf] = applyBaseline([undeclared({ logicalId: 'B' })], next, {
      currentSchemaProperties: CURRENT,
    });
    expect(bf!.newSchemaProperty).toBeUndefined();
    expect(bf!.note).toBe('appeared since record');
  });

  it('0.32.0 baseline with pending: inventory until record, then the key is dropped', async () => {
    const old = baseline({
      completeResources: ['Role'],
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
      schemaPropertiesPending: { Role: ['MaxSigninSessionDuration'] },
    });
    await mkdir(dirname(baselinePath('s', '111122223333', 'r')), { recursive: true });
    await writeFile(baselinePath('s', '111122223333', 'r'), JSON.stringify(old, null, 2), 'utf8');
    const loaded = (await loadBaseline('s', '111122223333', 'r'))!;
    expect(loaded.schemaPropertiesPending).toEqual({ Role: ['MaxSigninSessionDuration'] });
    expect(
      applyBaseline([undeclared()], loaded, { currentSchemaProperties: CURRENT })[0]!
        .newSchemaProperty
    ).toBe(true);
    await writeBaseline('s', 'r', '111122223333', [undeclared()], '{}', undefined, {
      allLogicalIds: ['Role'],
      previous: loaded,
      schemaProperties: CURRENT,
    });
    const raw = JSON.parse(await readFile(baselinePath('s', '111122223333', 'r'), 'utf8'));
    expect('schemaPropertiesPending' in raw).toBe(false);
    expect(raw.recorded.map((e: RecordedEntry) => e.path)).toEqual(['MaxSigninSessionDuration']);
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
    expect(mixed).toMatch(/new schema property, not yet recorded/);
    expect(unrecordedPreamble([schema], true)).toMatch(/have not been captured in your baseline/);
    expect(unrecordedPreamble([schema], true)).not.toMatch(/after your last record/);
  });
});
