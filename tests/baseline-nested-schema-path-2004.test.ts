// #2004 (nested): AWS also adds sub-properties under an EXISTING property (Aurora
// `ServerlessV2ScalingConfiguration.SecondsUntilAutoPause` arrived after the object itself).
// The top-level `schemaProperties` stamp cannot see that, so the value became confirmed
// "appeared since record" drift. `record` now also stamps the schema's NESTED property paths
// (`schemaPropertyPaths`, dotted, `*` for an array item); applyBaseline routes an entry-less
// value whose ancestor-or-self schema path is absent from that stamp but present in the
// current schema to `newSchemaProperty` inventory.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  applyBaseline,
  type ApplyBaselineOptions,
  type BaselineFile,
  baselinePath,
  buildSchemaProperties,
  loadBaseline,
  NEW_SCHEMA_PROPERTY_NOTE,
  type RecordedEntry,
  toSchemaPath,
  writeBaseline,
  writeBaselineFile,
} from '../src/baseline/baseline-file.js';
import { checkApplyBaselineOpts } from '../src/commands/check.js';
import { schemaPropertiesByType } from '../src/commands/gather.js';
import { ignoreApplyBaselineOpts } from '../src/commands/ignore.js';
import { baselineOpts as interactiveBaselineOpts } from '../src/commands/interactive-resolve.js';
import { revertBaselineOpts } from '../src/commands/stack-actions.js';
import type { Desired } from '../src/desired/template-adapter.js';
import { MAX_STAMPED_NESTED_PATHS, parseSchema } from '../src/schema/schema-strip.js';
import type { Finding, SchemaInfo } from '../src/types.js';

const CLUSTER = 'AWS::RDS::DBCluster';
const SV2 = 'ServerlessV2ScalingConfiguration';
const NEW_PATH = `${SV2}.SecondsUntilAutoPause`;
const TOP = [SV2, 'Engine', 'Tags', 'Env', 'Rules'];
const OLD_PATHS = [`${SV2}.MaxCapacity`, `${SV2}.MinCapacity`, 'Rules.*.Name', 'Env.Variables'];
const NEW_PATHS = [...OLD_PATHS, NEW_PATH, 'Rules.*.Added', 'Rules.*.Added.Deep'].sort();
const CURRENT = { [CLUSTER]: TOP };
const CURRENT_PATHS = { [CLUSTER]: NEW_PATHS };
const OPTS = { currentSchemaProperties: CURRENT, currentSchemaPropertyPaths: CURRENT_PATHS };

function baseline(overrides: Partial<BaselineFile> = {}): BaselineFile {
  return {
    schemaVersion: 2,
    stackName: 's',
    region: 'r',
    accountId: '111122223333',
    capturedAt: '',
    templateHash: '',
    recorded: [],
    completeResources: ['Db'],
    schemaProperties: { [CLUSTER]: TOP },
    schemaPropertyPaths: { [CLUSTER]: OLD_PATHS },
    ...overrides,
  };
}

function undeclared(overrides: Partial<Finding> = {}): Finding {
  return {
    tier: 'undeclared',
    logicalId: 'Db',
    resourceType: CLUSTER,
    path: NEW_PATH,
    actual: 300,
    ...overrides,
  };
}

const isNew = (
  f: Finding,
  b: BaselineFile = baseline(),
  opts: ApplyBaselineOptions = OPTS
): boolean | undefined => applyBaseline([f], b, opts)[0]?.newSchemaProperty;
const isDrift = (
  f: Finding,
  b: BaselineFile = baseline(),
  opts: ApplyBaselineOptions = OPTS
): boolean => {
  const out = applyBaseline([f], b, opts)[0]!;
  return out.unrecorded !== true && out.note === 'appeared since record';
};

describe('#2004 nested: parseSchema propertyPaths', () => {
  it('lists depth >= 2 paths with `*` for items, resolving $ref and variant branches', () => {
    const info = parseSchema(
      JSON.stringify({
        definitions: {
          Rule: { type: 'object', properties: { Name: {}, Action: { $ref: '#/definitions/Act' } } },
          Act: { type: 'object', properties: { Type: {} } },
          Variant: { type: 'object', properties: { FromVariant: {} } },
        },
        properties: {
          Flat: { type: 'string' },
          Rules: { type: 'array', items: { $ref: '#/definitions/Rule' } },
          Obj: {
            type: 'object',
            properties: { A: {} },
            oneOf: [{ $ref: '#/definitions/Variant' }],
          },
        },
      })
    );
    expect(info.propertyNames).toEqual(['Flat', 'Obj', 'Rules']);
    expect(info.propertyPaths).toEqual([
      'Obj.A',
      'Obj.FromVariant',
      'Rules.*.Action',
      'Rules.*.Action.Type',
      'Rules.*.Name',
    ]);
  });

  it('stops at free-form maps and at a recursive $ref (cycle guard)', () => {
    const info = parseSchema(
      JSON.stringify({
        definitions: {
          Node: {
            type: 'object',
            properties: { Label: {}, Child: { $ref: '#/definitions/Node' } },
          },
        },
        properties: {
          Env: {
            type: 'object',
            properties: {
              Variables: { type: 'object', patternProperties: { '.*': { type: 'string' } } },
            },
          },
          Params: { type: 'object', additionalProperties: { type: 'string' } },
          Tree: { $ref: '#/definitions/Node' },
        },
      })
    );
    expect(info.propertyPaths).toEqual(['Env.Variables', 'Tree.Child', 'Tree.Label']);
  });

  it('a missing body is not a fetch; a schema above the cap is not nested-stamped', () => {
    expect(parseSchema('{}').propertyPaths).toBeUndefined();
    const wide = Object.fromEntries(
      Array.from({ length: MAX_STAMPED_NESTED_PATHS + 1 }, (_, i) => [`P${i}`, {}])
    );
    const over = parseSchema(
      JSON.stringify({ properties: { Big: { type: 'object', properties: wide } } })
    );
    expect(over.propertyNames).toEqual(['Big']);
    expect(over.propertyPaths).toBeUndefined();
  });

  it('gather maps template types to the fetched nested paths', () => {
    const schemas = new Map<string, SchemaInfo>([
      [CLUSTER, { propertyNames: TOP, propertyPaths: NEW_PATHS } as SchemaInfo],
    ]);
    const res = [{ logicalId: 'Db', resourceType: CLUSTER, declared: {} }] as never;
    expect(schemaPropertiesByType(res, schemas, 'propertyPaths')).toEqual(CURRENT_PATHS);
  });
});

describe('#2004 nested: toSchemaPath', () => {
  it.each([
    ['A', 'A'],
    ['A.B.C', 'A.B.C'],
    ['Rules[Key=x].Added', 'Rules.*.Added'],
    ['Rules[0].Added.Deep', 'Rules.*.Added.Deep'],
    ['A[x.y].B', 'A.*.B'],
  ])('%s -> %s', (from, to) => expect(toSchemaPath(from)).toBe(to));
});

describe('#2004 nested: applyBaseline', () => {
  it('a value at a nested path AWS added after the record is new-schema inventory', () => {
    const out = applyBaseline([undeclared()], baseline(), OPTS)[0]!;
    expect(out.unrecorded).toBe(true);
    expect(out.newSchemaProperty).toBe(true);
    expect(out.note).toBe(NEW_SCHEMA_PROPERTY_NOTE);
  });

  it('a nested path already in the stamp stays "appeared since record" drift', () => {
    expect(isDrift(undeclared({ path: `${SV2}.MaxCapacity` }))).toBe(true);
  });

  it('a baseline without a nested stamp (written by 0.32.0) keeps the nested drift', () => {
    expect(isDrift(undeclared(), baseline({ schemaPropertyPaths: undefined }))).toBe(true);
  });

  it('no current nested paths (caller omitted them) keeps the nested drift', () => {
    expect(
      isDrift(undeclared(), baseline(), { ...OPTS, currentSchemaPropertyPaths: undefined })
    ).toBe(true);
  });

  it('a free-form map key is never new by itself', () => {
    expect(isDrift(undeclared({ path: 'Env.Variables.NEW_KEY' }))).toBe(true);
  });

  it('an array item path maps `[Key=x]` / `[0]` to `*`, and a deeper value rides its ancestor', () => {
    expect(isNew(undeclared({ path: 'Rules[Key=x].Added' }))).toBe(true);
    expect(isNew(undeclared({ path: 'Rules[0].Added.Deep.Leaf' }))).toBe(true);
    expect(isDrift(undeclared({ path: 'Rules[Key=x].Name' }))).toBe(true);
  });

  it('a recorded entry under a new nested path is reconciled as before', () => {
    const b = baseline({
      recorded: [{ logicalId: 'Db', resourceType: CLUSTER, path: NEW_PATH, value: 300 }],
    });
    expect(applyBaseline([undeclared()], b, OPTS)).toEqual([]);
    const changed = applyBaseline([undeclared({ actual: 600 })], b, OPTS)[0]!;
    expect(changed.unrecorded).toBeUndefined();
    expect(changed.desired).toBe(300);
  });

  it('a NOT-complete resource stays plain unrecorded (no flag)', () => {
    const out = applyBaseline([undeclared()], baseline({ completeResources: [] }), OPTS)[0]!;
    expect(out.unrecorded).toBe(true);
    expect(out.newSchemaProperty).toBeUndefined();
  });

  it('the ignore verb passes the current nested paths too', () => {
    const opts = ignoreApplyBaselineOpts({
      resources: [],
      schemaPropertiesByType: CURRENT,
      schemaPropertyPathsByType: CURRENT_PATHS,
    });
    expect(opts.currentSchemaPropertyPaths).toBe(CURRENT_PATHS);
  });

  it('check, revert and the interactive re-reconcile pass the current nested paths', () => {
    const d = {
      resources: [],
      schemaPropertiesByType: CURRENT,
      schemaPropertyPathsByType: CURRENT_PATHS,
    } as unknown as Desired;
    expect(checkApplyBaselineOpts(d).currentSchemaPropertyPaths).toBe(CURRENT_PATHS);
    expect(revertBaselineOpts(d).currentSchemaPropertyPaths).toBe(CURRENT_PATHS);
    expect(interactiveBaselineOpts({ desired: d }).currentSchemaPropertyPaths).toBe(CURRENT_PATHS);
  });
});

describe('#2004 nested: buildSchemaProperties (record)', () => {
  const TYPES = new Map([
    ['Db', CLUSTER],
    ['Db2', CLUSTER],
  ]);
  const build = (
    findings: Finding[],
    recorded: RecordedEntry[] = [],
    previous: BaselineFile = baseline(),
    extra: { modelRead?: string[]; currentPaths?: Record<string, string[]> } = {}
  ) =>
    buildSchemaProperties(CURRENT, findings, recorded, previous, {
      typeByLogical: TYPES,
      complete: ['Db', 'Db2'],
      currentPaths: CURRENT_PATHS,
      ...extra,
    });
  const entry = (path = NEW_PATH, logicalId = 'Db'): RecordedEntry => ({
    logicalId,
    resourceType: CLUSTER,
    path,
    value: 300,
  });

  it('advances the nested stamp as the union, with nothing pending when the value was recorded', () => {
    const prev = baseline({ schemaPropertyPaths: { [CLUSTER]: [...OLD_PATHS, 'Gone.Path'] } });
    expect(build([undeclared()], [entry()], prev)).toEqual({
      schemaProperties: { [CLUSTER]: [...TOP].sort() },
      schemaPropertyPaths: { [CLUSTER]: [...NEW_PATHS, 'Gone.Path'].sort() },
    });
  });

  it('first nested stamp (a 0.32.0 baseline): stamp as is, nothing pending', () => {
    const out = build([undeclared()], [], baseline({ schemaPropertyPaths: undefined }));
    expect(out.schemaPropertyPaths).toEqual(CURRENT_PATHS);
    expect(out.schemaPropertiesPending).toBeUndefined();
  });

  it('carries the nested stamp of an unfetched type; prunes a type that left the template', () => {
    const prev = baseline({
      schemaPropertyPaths: { [CLUSTER]: OLD_PATHS, 'AWS::Gone::T': ['A.B'] },
    });
    const out = buildSchemaProperties(undefined, [], [], prev, {
      typeByLogical: TYPES,
      complete: ['Db'],
      currentPaths: undefined,
    });
    expect(out.schemaPropertyPaths).toEqual({ [CLUSTER]: OLD_PATHS });
  });

  it('omits the nested stamp when nothing is known', () => {
    const out = buildSchemaProperties(undefined, [], [], undefined, {});
    expect(out).toEqual({});
  });

  it('a DECLINED nested value is pending on its own path and resource only', () => {
    const out = build([undeclared(), undeclared({ logicalId: 'Db2' })], [entry(NEW_PATH, 'Db2')]);
    expect(out.schemaPropertiesPending).toEqual({ Db: [NEW_PATH] });
  });

  it('a declined array-item value under a new nested path pends that element only', () => {
    const out = build([undeclared({ path: 'Rules[Key=x].Added' })]);
    expect(out.schemaPropertiesPending).toEqual({ Db: ['Rules[Key=x].Added'] });
  });

  it('an UNREAD model pends the gained schema paths (a `*` matches any element)', () => {
    const out = build([], [], baseline(), { modelRead: ['Db2'] });
    expect(out.schemaPropertiesPending).toEqual({
      Db: ['Rules.*.Added', NEW_PATH],
    });
    const next = baseline({
      completeResources: ['Db', 'Db2'],
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: out.schemaPropertiesPending!,
    });
    expect(isNew(undeclared({ path: 'Rules[Key=y].Added.Deep' }), next)).toBe(true);
    expect(isDrift(undeclared({ path: 'Rules[Key=y].Name' }), next)).toBe(true);
    expect(isDrift(undeclared({ logicalId: 'Db2' }), next)).toBe(true);
  });

  it('pending lifecycle: a pattern narrows to the declined element, then clears when captured', () => {
    const p1 = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: ['Rules.*.Added'] },
    });
    const declined = undeclared({ path: 'Rules[Key=x].Added' });
    const recordedY = undeclared({ path: 'Rules[Key=y].Added' });
    const out = build([declined, recordedY], [entry('Rules[Key=y].Added')], p1);
    expect(out.schemaPropertiesPending).toEqual({ Db: ['Rules[Key=x].Added'] });
    const p2 = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: out.schemaPropertiesPending!,
    });
    // a strict container left uncaptured keeps the entry as is (never widens)
    const parent = undeclared({ path: 'Rules[Key=x]' });
    expect(build([parent], [], p2).schemaPropertiesPending).toEqual({
      Db: ['Rules[Key=x].Added'],
    });
    // captured -> cleared
    expect(
      build([declined], [entry('Rules[Key=x].Added')], p2).schemaPropertiesPending
    ).toBeUndefined();
  });

  it('a strict container of a pattern entry keeps the pattern whole', () => {
    const p = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: ['Rules.*.Added'] },
    });
    expect(build([undeclared({ path: 'Rules[Key=x]' })], [], p).schemaPropertiesPending).toEqual({
      Db: ['Rules.*.Added'],
    });
  });
});

describe('#2004 nested: baseline file round trip, validation and lifecycle', () => {
  let cwd: string;
  let dir: string;
  beforeEach(async () => {
    cwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'cdkrd-nested-2004-'));
    process.chdir(dir);
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  it('writes a sorted, de-duplicated nested stamp that loads back; omits an empty one', async () => {
    await writeBaselineFile(
      baseline({ schemaPropertyPaths: { 'AWS::Z::Z': ['b.c', 'a.b', 'a.b'], [CLUSTER]: [] } })
    );
    const raw = JSON.parse(await readFile(baselinePath('s', '111122223333', 'r'), 'utf8'));
    expect(raw.schemaPropertyPaths).toEqual({ [CLUSTER]: [], 'AWS::Z::Z': ['a.b', 'b.c'] });
    expect((await loadBaseline('s', '111122223333', 'r'))?.schemaPropertyPaths).toEqual(
      raw.schemaPropertyPaths
    );
    await writeBaselineFile(baseline({ schemaPropertyPaths: {} }));
    const raw2 = JSON.parse(await readFile(baselinePath('s', '111122223333', 'r'), 'utf8'));
    expect('schemaPropertyPaths' in raw2).toBe(false);
  });

  it.each([
    [['x'], /`schemaPropertyPaths` must be an object/],
    [{ [CLUSTER]: 'A.B' }, /"AWS::RDS::DBCluster" must map to an array of strings/],
    [{ [CLUSTER]: ['A.B', 1] }, /"AWS::RDS::DBCluster"\[1\] must be a string/],
  ])('rejects a malformed nested stamp %j', async (value, msg) => {
    await writeBaselineFile(baseline());
    const p = baselinePath('s', '111122223333', 'r');
    const raw = JSON.parse(await readFile(p, 'utf8'));
    raw.schemaPropertyPaths = value;
    await writeFile(p, JSON.stringify(raw), 'utf8');
    await expect(loadBaseline('s', '111122223333', 'r')).rejects.toThrow(msg);
  });

  it('lifecycle: nested inventory -> record pins entry + stamp -> a later change is drift', async () => {
    const prior = baseline();
    expect(isNew(undeclared(), prior)).toBe(true);
    await writeBaseline('s', 'r', '111122223333', [undeclared()], '{}', undefined, {
      allLogicalIds: ['Db'],
      previous: prior,
      schemaProperties: CURRENT,
      schemaPropertyPaths: CURRENT_PATHS,
      templateTypeByLogical: new Map([['Db', CLUSTER]]),
    });
    const next = (await loadBaseline('s', '111122223333', 'r'))!;
    expect(next.schemaPropertyPaths?.[CLUSTER]).toEqual(NEW_PATHS);
    expect(next.schemaPropertiesPending).toBeUndefined();
    expect(applyBaseline([undeclared()], next, OPTS)).toEqual([]);
    const changed = applyBaseline([undeclared({ actual: 600 })], next, OPTS)[0]!;
    expect(changed.unrecorded).toBeUndefined();
    expect(changed.desired).toBe(300);
  });
});

describe('#2004 nested: applyBaseline stays linear on a large stack', () => {
  it('500 resources x 20 undeclared findings against 300 stamped paths per type', () => {
    const TYPES = 5;
    const stamped: Record<string, string[]> = {};
    const now: Record<string, string[]> = {};
    const nowPaths: Record<string, string[]> = {};
    const stampedPaths: Record<string, string[]> = {};
    for (let t = 0; t < TYPES; t++) {
      const type = `AWS::Perf::T${t}`;
      stamped[type] = Array.from({ length: 300 }, (_, i) => `P${i}`);
      now[type] = [...stamped[type], 'Added'];
      stampedPaths[type] = Array.from({ length: 300 }, (_, i) => `P${i}.Sub${i}.Leaf`);
      nowPaths[type] = [...stampedPaths[type], 'P1.NewSub'];
    }
    const findings: Finding[] = [];
    const complete: string[] = [];
    const pending: Record<string, string[]> = {};
    for (let r = 0; r < 500; r++) {
      const logicalId = `R${r}`;
      const resourceType = `AWS::Perf::T${r % TYPES}`;
      complete.push(logicalId);
      pending[logicalId] = Array.from({ length: 20 }, (_, i) => `P${i}.Pending${i}`);
      for (let i = 0; i < 20; i++)
        findings.push({
          tier: 'undeclared',
          logicalId,
          resourceType,
          path: i === 0 ? 'P1.NewSub.X' : `P${i * 7}[Key=k${i}].Sub.Leaf${i}`,
          actual: i,
        });
    }
    const b = baseline({
      completeResources: complete,
      schemaProperties: stamped,
      schemaPropertyPaths: stampedPaths,
      schemaPropertiesPending: pending,
    });
    const t0 = performance.now();
    const out = applyBaseline(findings, b, {
      currentSchemaProperties: now,
      currentSchemaPropertyPaths: nowPaths,
    });
    const ms = performance.now() - t0;
    expect(out).toHaveLength(10_000);
    expect(out.filter((f) => f.newSchemaProperty).length).toBe(500);
    expect(ms).toBeLessThan(2000);
  });
});
