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

describe('#2004 buildSchemaProperties (record)', () => {
  const prev = baseline();
  const NEW = 'MaxSigninSessionDuration';
  const TYPES = new Map([
    ['Role', ROLE],
    ['Role2', ROLE],
  ]);
  const build = (
    findings: Finding[],
    complete: string[] = ['Role', 'Role2'],
    recorded: RecordedEntry[] = [],
    previous: BaselineFile = prev,
    current: Record<string, string[]> = CURRENT
  ) =>
    buildSchemaProperties(current, findings, recorded, previous, {
      typeByLogical: TYPES,
      complete,
    });
  const entry = (logicalId: string, path = NEW): RecordedEntry => ({
    logicalId,
    resourceType: ROLE,
    path,
    value: 3600,
  });

  it('stamps the full current list, no pending, when there is no previous stamp for the type', () => {
    expect(build([undeclared()], ['Role'], [], baseline({ schemaProperties: undefined }))).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    });
  });

  it('advances the stamp with nothing pending when the new value was recorded / is unset', () => {
    expect(build([undeclared()], ['Role'], [entry('Role')])).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    });
    expect(build([])).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
  });

  it('a DECLINED / IGNORED new value is pending on THAT resource only', () => {
    expect(build([undeclared()])).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
      schemaPropertiesPending: { Role: [NEW] },
    });
    const ignored: Finding = { ...undeclared(), tier: 'ignored', ignoredFrom: 'undeclared' };
    expect(build([ignored]).schemaPropertiesPending).toEqual({ Role: [NEW] });
  });

  it('same type, two resources: one records the new property, the other declines it', () => {
    const findings = [undeclared(), undeclared({ logicalId: 'Role2' })];
    expect(build(findings, ['Role', 'Role2'], [entry('Role')]).schemaPropertiesPending).toEqual({
      Role2: [NEW],
    });
  });

  it('a value on a NOT-complete resource is never pending', () => {
    expect(build([undeclared({ logicalId: 'Role2' })], ['Role']).schemaPropertiesPending).toBe(
      undefined
    );
  });

  it.each<[string, Partial<Finding>]>([
    ['skipped', { tier: 'skipped', path: '' }],
    ['deleted', { tier: 'deleted', path: '' }],
    ['whole-resource readGap', { tier: 'readGap', path: '' }],
    ['model read failed', { tier: 'undeclared', path: 'Other', modelReadFailed: true }],
    ['readGap ON the new property', { tier: 'readGap', path: `${NEW}.Inner` }],
  ])('a complete resource unread as %s keeps the new name pending', (_label, shape) => {
    const f = { logicalId: 'Role2', resourceType: ROLE, ...shape } as Finding;
    const recorded = shape.tier === 'undeclared' ? [entry('Role2', 'Other')] : [];
    const out = build([f], ['Role', 'Role2'], recorded);
    expect(out.schemaProperties?.[ROLE]).toEqual(NEW_ROLE_SCHEMA);
    // a whole-model miss pends the whole name; a readGap pends only its own path (I2)
    const own = shape.tier === 'readGap' && shape.path !== '' ? shape.path! : NEW;
    expect(out.schemaPropertiesPending).toEqual({ Role2: [own] });
    // not in the complete set written this run -> nothing pending
    expect(build([f], ['Role'], recorded).schemaPropertiesPending).toBeUndefined();
  });

  it('a recurring property-level readGap on ANOTHER property does not keep anything pending', () => {
    const masked: Finding = {
      tier: 'readGap',
      logicalId: 'Role2',
      resourceType: ROLE,
      path: 'Description',
      note: 'declared but not returned by live read',
    };
    expect(build([masked])).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
  });

  it('write-only / compare-only readGaps on the new property are not unread values', () => {
    const gap: Finding = { tier: 'readGap', logicalId: 'Role2', resourceType: ROLE, path: NEW };
    expect(build([{ ...gap, writeOnly: true }]).schemaPropertiesPending).toBeUndefined();
    expect(build([{ ...gap, compareOnly: true }]).schemaPropertiesPending).toBeUndefined();
  });

  it.each([`${NEW}[Key=x]`, `${NEW}[0]`, `${NEW}.A[id].B`])(
    'a bracketed / nested path %s under a new property is pending as that exact path',
    (path) => {
      expect(build([undeclared({ path })]).schemaPropertiesPending).toEqual({ Role: [path] });
      // ...and applyBaseline reads it back under the same path (and only there)
      const b = baseline({
        schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
        schemaPropertiesPending: { Role: [path] },
      });
      const [hit, sibling] = applyBaseline(
        [undeclared({ path }), undeclared({ path: `${NEW}.Other` })],
        b,
        { currentSchemaProperties: CURRENT }
      );
      expect(hit!.newSchemaProperty).toBe(true);
      expect(sibling!.note).toBe('appeared since record');
    }
  );

  it('R1: a pending entry survives a re-record while its property is absent from the schema', () => {
    const p = baseline({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
      schemaPropertiesPending: { Role: [NEW] },
    });
    // the property briefly dropped out of the fetched schema: no finding for it this run
    const during = build([], ['Role'], [], p, { [ROLE]: OLD_ROLE_SCHEMA });
    expect(during.schemaPropertiesPending).toEqual({ Role: [NEW] });
    // it comes back, the value is unchanged and still not recorded -> inventory, not drift
    const [f] = applyBaseline([undeclared()], baseline(during), {
      currentSchemaProperties: CURRENT,
    });
    expect(f!.newSchemaProperty).toBe(true);
    expect(f!.unrecorded).toBe(true);
  });

  it('R2: recording P.A while P.B is declined keeps only P.B pending; P.A and new children are watched', () => {
    const pa = undeclared({ path: `${NEW}.A`, nested: true, actual: 1 });
    const pb = undeclared({ path: `${NEW}.B`, nested: true, actual: 2 });
    const out = build([pa, pb], ['Role'], [entry('Role', `${NEW}.A`)]);
    expect(out.schemaPropertiesPending).toEqual({ Role: [`${NEW}.B`] });
    const b = baseline({
      ...out,
      recorded: [{ ...entry('Role', `${NEW}.A`), value: 1 }],
    });
    const [a, bb, c] = applyBaseline(
      [{ ...pa, actual: 9 }, pb, undeclared({ path: `${NEW}.C`, nested: true })],
      b,
      { currentSchemaProperties: CURRENT }
    );
    expect(a!.desired).toBe(1); // recorded child: compared against its entry -> drift
    expect(a!.unrecorded).toBeUndefined();
    expect(bb!.newSchemaProperty).toBe(true); // the declined child stays inventory
    expect(c!.note).toBe('appeared since record'); // a child that appeared later is drift
  });

  it('R2: a child at its AWS default (folded, nothing to record) is not pending', () => {
    const atDefault: Finding = { ...undeclared({ path: `${NEW}.B` }), tier: 'atDefault' };
    expect(build([atDefault], ['Role']).schemaPropertiesPending).toBeUndefined();
  });

  it('R3: logicalIds / types named like Object.prototype members never crash or match', () => {
    const p = baseline({
      completeResources: ['constructor', 'toString'],
      schemaProperties: { [ROLE]: OLD_ROLE_SCHEMA },
    });
    const types = new Map([
      ['constructor', ROLE],
      ['toString', 'hasOwnProperty'],
    ]);
    expect(() =>
      buildSchemaProperties(CURRENT, [], [], p, {
        typeByLogical: types,
        complete: ['constructor', 'toString'],
      })
    ).not.toThrow();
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

  it('a stamped name is never pending because its value went unrecorded', () => {
    const f = undeclared({ path: 'MaxSessionDuration', actual: 7200 });
    expect(build([f]).schemaPropertiesPending).toBeUndefined();
  });

  it('a previously pending name clears once captured, stays while still uncaptured', () => {
    const p = baseline({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
      schemaPropertiesPending: { Role: [NEW] },
    });
    expect(build([undeclared()], ['Role'], [], p).schemaPropertiesPending).toEqual({ Role: [NEW] });
    expect(build([undeclared()], ['Role'], [entry('Role')], p).schemaPropertiesPending).toBe(
      undefined
    );
    expect(build([], ['Role'], [], p).schemaPropertiesPending).toBeUndefined(); // read, unset
  });

  it('schema shrink -> restore: a stamped name never leaves the stamp (C2)', () => {
    const p = baseline({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
    const shrunk = build([], ['Role'], [], p, { [ROLE]: OLD_ROLE_SCHEMA });
    expect(shrunk.schemaProperties?.[ROLE]).toEqual(NEW_ROLE_SCHEMA);
    const restored = buildSchemaProperties(CURRENT, [], [], baseline(shrunk), {
      typeByLogical: TYPES,
      complete: ['Role'],
    });
    expect(restored).toEqual({ schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA } });
    // ...so a later change to that known property is still confirmed drift
    const out = applyBaseline([undeclared()], baseline(restored), {
      currentSchemaProperties: CURRENT,
    });
    expect(out[0]!.note).toBe('appeared since record');
  });

  it('a type not fetched this run keeps its stamp and pending; departed types are pruned', () => {
    const p = baseline({
      schemaProperties: {
        [ROLE]: OLD_ROLE_SCHEMA,
        'AWS::SQS::Queue': ['QueueName'],
        'AWS::Gone::T': ['X'],
      },
      schemaPropertiesPending: { Q: ['QueueName'], GoneRes: ['X'] },
    });
    // the Queue's DescribeType failed and it produced NO finding: still kept (template type)
    expect(
      buildSchemaProperties(CURRENT, [], [], p, {
        typeByLogical: new Map([
          ['Role', ROLE],
          ['Q', 'AWS::SQS::Queue'],
        ]),
        complete: ['Role', 'Q'],
      })
    ).toEqual({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA, 'AWS::SQS::Queue': ['QueueName'] },
      schemaPropertiesPending: { Q: ['QueueName'] },
    });
    // without the template map nothing is pruned
    expect(
      Object.keys(buildSchemaProperties(CURRENT, [], [], p).schemaProperties ?? {}).sort()
    ).toEqual([ROLE, 'AWS::Gone::T', 'AWS::SQS::Queue'].sort());
  });

  it('with nothing known writes no field (old-shaped files stay byte-identical)', () => {
    expect(buildSchemaProperties(undefined, [], [], undefined)).toEqual({});
    expect(buildSchemaProperties({}, [], [], undefined, { typeByLogical: new Map() })).toEqual({});
  });
});

describe('#2004 pending invariants: never wider than what went uncaptured', () => {
  const NEW = 'MaxSigninSessionDuration';
  const TYPES = new Map([['Role', ROLE]]);
  const stamped = (pendingPaths?: string[]): BaselineFile =>
    baseline({
      schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
      ...(pendingPaths && { schemaPropertiesPending: { Role: pendingPaths } }),
    });
  const run = (findings: Finding[], previous: BaselineFile, modelRead: string[] = ['Role']) =>
    buildSchemaProperties(CURRENT, findings, [], previous, {
      typeByLogical: TYPES,
      complete: ['Role'],
      modelRead,
    }).schemaPropertiesPending;

  it('I1: a pending P.B never widens to P when the parent P is left unrecorded', () => {
    const p = stamped([`${NEW}.B`]);
    const pending = run([undeclared({ path: NEW })], p);
    expect(pending).toEqual({ Role: [`${NEW}.B`] });
    // so P itself (and a later P.C) is confirmed drift, only P.B stays inventory
    const b = baseline({ ...stamped(), schemaPropertiesPending: pending! });
    const [whole, pc, pb] = applyBaseline(
      [
        undeclared({ path: NEW }),
        undeclared({ path: `${NEW}.C` }),
        undeclared({ path: `${NEW}.B` }),
      ],
      b,
      { currentSchemaProperties: CURRENT }
    );
    expect(whole!.note).toBe('appeared since record');
    expect(pc!.note).toBe('appeared since record');
    expect(pb!.newSchemaProperty).toBe(true);
  });

  it('I1: a pending entry may shrink to the narrower uncaptured paths under it', () => {
    const p = stamped([NEW]);
    expect(run([undeclared({ path: `${NEW}.X` })], p)).toEqual({ Role: [`${NEW}.X`] });
    expect(run([], p)).toBeUndefined(); // read, nothing uncaptured -> cleared
  });

  it('I2: a readGap on P[0].A pends only P[0].A, so a change to P[1].B is drift', () => {
    const gap: Finding = {
      tier: 'readGap',
      logicalId: 'Role',
      resourceType: ROLE,
      path: `${NEW}[0].A`,
    };
    const pending = run([gap], baseline());
    expect(pending).toEqual({ Role: [`${NEW}[0].A`] });
    const b = baseline({ ...stamped(), schemaPropertiesPending: pending! });
    const [p1] = applyBaseline([undeclared({ path: `${NEW}[1].B` })], b, {
      currentSchemaProperties: CURRENT,
    });
    expect(p1!.note).toBe('appeared since record');
    // a readGap on an ancestor of an existing pending entry keeps that entry, not the ancestor
    expect(run([{ ...gap, path: NEW }], stamped([`${NEW}.B`]))).toEqual({ Role: [`${NEW}.B`] });
  });

  it('I3: a child-scan skipped gap on a READ parent does not pend the whole name', () => {
    const scan: Finding = {
      tier: 'skipped',
      logicalId: 'Role',
      resourceType: ROLE,
      path: '',
      note: 'added-resource scan: ThrottlingException',
    };
    expect(run([scan], baseline())).toBeUndefined();
    // the same finding on a resource whose own model was NOT read does
    expect(run([scan], baseline(), [])).toEqual({ Role: [NEW] });
  });
});

describe('#2004 applyBaseline: per-resource pending exception', () => {
  const b = baseline({
    completeResources: ['Role', 'Role2'],
    schemaProperties: { [ROLE]: NEW_ROLE_SCHEMA },
    schemaPropertiesPending: { Role2: ['MaxSigninSessionDuration'] },
  });
  it('a pending name is inventory on that resource and drift on its sibling', () => {
    const [sibling, pending] = applyBaseline(
      [undeclared(), undeclared({ logicalId: 'Role2' })],
      b,
      { currentSchemaProperties: CURRENT }
    );
    expect(sibling!.note).toBe('appeared since record');
    expect(sibling!.unrecorded).toBeUndefined();
    expect(pending!.newSchemaProperty).toBe(true);
    expect(pending!.unrecorded).toBe(true);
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

  it.each([
    [['x'], /`schemaPropertiesPending` must be an object mapping logicalId/],
    [{ Role: 'X' }, /`schemaPropertiesPending`: "Role" must map to an array of strings/],
  ])('rejects a malformed pending map %j', async (value, msg) => {
    await writeBaselineFile(baseline());
    const p = baselinePath('s', '111122223333', 'r');
    const raw = JSON.parse(await readFile(p, 'utf8'));
    raw.schemaPropertiesPending = value;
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

  const TWO = new Map([
    ['A', ROLE],
    ['B', ROLE],
  ]);
  const twoPrior = (): BaselineFile => baseline({ completeResources: ['A', 'B'] });

  it('C1 regression: A observed at its default, B skipped -> a later change on A is drift', async () => {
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
    expect(next?.schemaPropertiesPending).toEqual({ B: ['MaxSigninSessionDuration'] });
    // later: A changed away from the default out of band -> confirmed drift (fails --fail)
    const [a] = applyBaseline([undeclared({ logicalId: 'A', actual: 7200 })], next, {
      currentSchemaProperties: CURRENT,
    });
    expect(a!.unrecorded).toBeUndefined();
    expect(a!.note).toBe('appeared since record');
    expect(buildStackJson([a!], 's').code).toBe(1);
    // ...while B, never read when the stamp advanced, is still new-schema inventory
    const [bf] = applyBaseline([undeclared({ logicalId: 'B' })], next, {
      currentSchemaProperties: CURRENT,
    });
    expect(bf!.newSchemaProperty).toBe(true);
  });

  it('two resources of one type: re-record A only, then a change on A is drift, B stays inventory', async () => {
    const findings = [undeclared({ logicalId: 'A' }), undeclared({ logicalId: 'B' })];
    const recorded = [
      { logicalId: 'A', resourceType: ROLE, path: 'MaxSigninSessionDuration', value: 3600 },
    ];
    await writeBaseline('s', 'r', '111122223333', findings, '{}', recorded, {
      allLogicalIds: ['A', 'B'],
      previous: twoPrior(),
      schemaProperties: CURRENT,
      templateTypeByLogical: TWO,
    });
    const next = await loadBaseline('s', '111122223333', 'r');
    expect(next?.completeResources).toEqual(['A', 'B']);
    const out = applyBaseline(
      [undeclared({ logicalId: 'A', actual: 7200 }), undeclared({ logicalId: 'B' })],
      next,
      { currentSchemaProperties: CURRENT }
    );
    expect(out[0]!.desired).toBe(3600);
    expect(out[0]!.unrecorded).toBeUndefined();
    expect(out[1]!.newSchemaProperty).toBe(true);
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
