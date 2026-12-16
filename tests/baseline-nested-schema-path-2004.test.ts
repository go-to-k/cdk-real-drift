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
          Any: { anyOf: [{ type: 'object', properties: { FromAny: {} } }] },
          All: {
            allOf: [
              { type: 'object', properties: { FromAll: {} } },
              { allOf: [{ properties: { Nested: {} } }] },
            ],
          },
        },
      })
    );
    expect(info.propertyNames).toEqual(['All', 'Any', 'Flat', 'Obj', 'Rules']);
    expect(info.propertyPaths).toEqual([
      'All.FromAll',
      'All.Nested',
      'Any.FromAny',
      'Obj.A',
      'Obj.FromVariant',
      'Rules.*.Action',
      'Rules.*.Action.Type',
      'Rules.*.Name',
    ]);
  });

  it('H2: an open object without `properties` is a boundary in every spelling', () => {
    const info = parseSchema(
      JSON.stringify({
        properties: {
          AddTrue: { type: 'object', additionalProperties: true },
          Bare: { type: 'object' },
          Multi: { type: ['string', 'object'] },
          Branch: {
            oneOf: [
              { type: 'object', properties: { Fixed: {} } },
              { type: 'object' },
              { type: 'object', additionalProperties: true },
            ],
          },
          Closed: { type: 'object', properties: { A: {} }, additionalProperties: false },
        },
      })
    );
    expect(info.propertyPaths).toEqual([
      'AddTrue.**',
      'Bare.**',
      'Branch.**',
      'Branch.Fixed',
      'Closed.A',
      'Multi.**',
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
          // X2: one branch is a map, the other lists a fixed property
          Mixed: {
            oneOf: [
              { type: 'object', properties: { Fixed: {} } },
              { type: 'object', additionalProperties: { type: 'string' } },
            ],
          },
        },
      })
    );
    // a free-form map and an unexpanded recursive $ref end in a `.**` boundary marker
    expect(info.propertyPaths).toEqual([
      'Env.Variables',
      'Env.Variables.**',
      'Mixed.**',
      'Mixed.Fixed',
      'Params.**',
      'Tree.Child',
      'Tree.Child.**',
      'Tree.Label',
    ]);
  });

  it('a missing body is not a fetch; a schema above the cap is not nested-stamped', () => {
    expect(parseSchema('{}').propertyPaths).toBeUndefined();
    const schemaOf = (n: number): string =>
      JSON.stringify({
        properties: {
          Big: {
            type: 'object',
            properties: Object.fromEntries(Array.from({ length: n }, (_, i) => [`P${i}`, {}])),
          },
        },
      });
    expect(parseSchema(schemaOf(MAX_STAMPED_NESTED_PATHS)).propertyPaths).toHaveLength(
      MAX_STAMPED_NESTED_PATHS
    );
    const over = parseSchema(schemaOf(MAX_STAMPED_NESTED_PATHS + 1));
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

  it('X2: a map key equal to a fixed name of another branch is never new (boundary marker)', () => {
    const top = [...TOP, 'Mixed'];
    const b = baseline({ schemaProperties: { [CLUSTER]: top } });
    const withMarker = {
      currentSchemaProperties: { [CLUSTER]: top },
      currentSchemaPropertyPaths: { [CLUSTER]: [...NEW_PATHS, 'Mixed.**', 'Mixed.Fixed'] },
    };
    expect(isDrift(undeclared({ path: 'Mixed.Fixed' }), b, withMarker)).toBe(true);
    // without a marker it would be new; the classifier's free-form flag alone keeps it drift
    const noMarker = {
      currentSchemaProperties: { [CLUSTER]: top },
      currentSchemaPropertyPaths: { [CLUSTER]: [...NEW_PATHS, 'Mixed.Fixed'] },
    };
    expect(isNew(undeclared({ path: 'Mixed.Fixed' }), b, noMarker)).toBe(true);
    expect(isDrift(undeclared({ path: 'Mixed.Fixed', freeFormKey: true }), b, noMarker)).toBe(true);
  });

  it('X5: a recursion boundary in the stamp keeps a later inlined expansion from looking new', () => {
    const top = [...TOP, 'Tree'];
    const b = baseline({
      schemaProperties: { [CLUSTER]: top },
      schemaPropertyPaths: { [CLUSTER]: [...OLD_PATHS, 'Tree.Child', 'Tree.Child.**'] },
    });
    const opts = {
      currentSchemaProperties: { [CLUSTER]: top },
      currentSchemaPropertyPaths: { [CLUSTER]: [...NEW_PATHS, 'Tree.Child', 'Tree.Child.Label'] },
    };
    expect(isDrift(undeclared({ path: 'Tree.Child.Label' }), b, opts)).toBe(true);
    expect(isNew(undeclared(), b, opts)).toBe(true); // a real addition elsewhere still is
  });

  it('T4: a NEW top-level name with nested paths under it is new via the top-level stamp', () => {
    const opts = {
      currentSchemaProperties: { [CLUSTER]: [...TOP, 'Brand'] },
      currentSchemaPropertyPaths: { [CLUSTER]: [...NEW_PATHS, 'Brand.Sub'] },
    };
    expect(isNew(undeclared({ path: 'Brand.Sub' }), baseline(), opts)).toBe(true);
  });

  it('T1: a value strictly under a pending value path is new; a near-miss sibling is drift', () => {
    const b = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: ['Rules[Key=x].Added'] },
    });
    expect(isNew(undeclared({ path: 'Rules[Key=x].Added.Deep' }), b)).toBe(true);
    expect(isNew(undeclared({ path: 'Rules[Key=x].Added' }), b)).toBe(true);
    expect(isDrift(undeclared({ path: 'Rules[Key=xy].Added' }), b)).toBe(true);
    expect(isDrift(undeclared({ path: 'Rules[Key=x].Name' }), b)).toBe(true);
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

  it('X1: a declined container on ONE element narrows a pattern to that element', () => {
    const p = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: ['Rules.*.Added'] },
    });
    const out = build([undeclared({ path: 'Rules[Key=x]' })], [], p).schemaPropertiesPending;
    expect(out).toEqual({ Db: ['Rules[Key=x].Added'] });
    const next = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: out!,
    });
    // a value added out of band later on ANOTHER element is drift
    expect(isDrift(undeclared({ path: 'Rules[Key=y].Added' }), next)).toBe(true);
    expect(isNew(undeclared({ path: 'Rules[Key=x].Added' }), next)).toBe(true);
  });

  it('X1: a declined container of a GAINED nested path pends it on that element only', () => {
    expect(build([undeclared({ path: 'Rules[Key=x]' })]).schemaPropertiesPending).toEqual({
      Db: ['Rules[Key=x].Added'],
    });
  });

  it('X3: a readGap on the PARENT of a gained child pends the child', () => {
    const gap = (path: string): Finding => ({ ...undeclared({ path }), tier: 'readGap' });
    expect(build([gap(SV2)]).schemaPropertiesPending).toEqual({ Db: [NEW_PATH] });
    expect(build([gap('Rules[Key=x]')]).schemaPropertiesPending).toEqual({
      Db: ['Rules[Key=x].Added'],
    });
  });

  it('H1: nothing at or below a boundary is gained or pended, after an unread or declined record', () => {
    const top = [...TOP, 'Mixed', 'Tree'];
    const prev = baseline({
      schemaProperties: { [CLUSTER]: top },
      schemaPropertyPaths: { [CLUSTER]: [...OLD_PATHS, 'Mixed.**', 'Tree.Child', 'Tree.Child.**'] },
    });
    // the current schema lists a fixed branch name under the map and inlines the recursion
    const curPaths = {
      [CLUSTER]: [...OLD_PATHS, 'Mixed.**', 'Mixed.Fixed', 'Tree.Child', 'Tree.Child.Value'],
    };
    const run = (findings: Finding[], modelRead?: string[]) =>
      buildSchemaProperties({ [CLUSTER]: top }, findings, [], prev, {
        typeByLogical: new Map([['Db', CLUSTER]]),
        complete: ['Db'],
        currentPaths: curPaths,
        ...(modelRead && { modelRead }),
      }).schemaPropertiesPending;
    expect(run([], [])).toBeUndefined(); // unread model
    const declined = [
      undeclared({ path: 'Mixed.Fixed', freeFormKey: true }),
      undeclared({ path: 'Tree.Child.Value' }),
      undeclared({ path: 'Mixed' }),
      undeclared({ path: 'Tree.Child' }),
    ];
    expect(run(declined)).toBeUndefined();
    // so after the re-record both stay confirmed drift
    const next = baseline({
      schemaProperties: { [CLUSTER]: top },
      schemaPropertyPaths: { [CLUSTER]: [...curPaths[CLUSTER]!, 'Tree.Child.**'] },
    });
    const opts = {
      currentSchemaProperties: { [CLUSTER]: top },
      currentSchemaPropertyPaths: curPaths,
    };
    expect(isDrift(undeclared({ path: 'Mixed.Fixed', freeFormKey: true }), next, opts)).toBe(true);
    expect(isDrift(undeclared({ path: 'Tree.Child.Value' }), next, opts)).toBe(true);
  });

  it('H1: a declined key of a NEW top-level map still pends (the whole property is new)', () => {
    const top = [...TOP, 'Params'];
    const out = buildSchemaProperties(
      { [CLUSTER]: top },
      [undeclared({ path: 'Params.k', freeFormKey: true })],
      [],
      baseline(),
      {
        typeByLogical: TYPES,
        complete: ['Db'],
        currentPaths: { [CLUSTER]: [...NEW_PATHS, 'Params.**'] },
      }
    );
    expect(out.schemaPropertiesPending).toEqual({ Db: ['Params.k'] });
  });

  it('M1: above the nested cap (no current paths) pending and the nested stamp are kept', () => {
    const p = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: [NEW_PATH, 'Rules[Key=x].Added'] },
    });
    const out = buildSchemaProperties(CURRENT, [undeclared()], [entry()], p, {
      typeByLogical: TYPES,
      complete: ['Db'],
      currentPaths: undefined,
    });
    expect(out.schemaPropertiesPending).toEqual({ Db: ['Rules[Key=x].Added', NEW_PATH] });
    expect(out.schemaPropertyPaths).toEqual({ [CLUSTER]: NEW_PATHS });
    // back under the cap: still pending -> still inventory, not false drift
    const next = baseline({
      schemaPropertyPaths: out.schemaPropertyPaths!,
      schemaPropertiesPending: out.schemaPropertiesPending!,
    });
    expect(isNew(undeclared({ path: 'Rules[Key=x].Added' }), next)).toBe(true);
  });

  it('X4: a pending nested entry survives a re-record while its schema path is absent', () => {
    const p = baseline({
      schemaPropertyPaths: { [CLUSTER]: NEW_PATHS },
      schemaPropertiesPending: { Db: [NEW_PATH] },
    });
    const shrunk = { [CLUSTER]: NEW_PATHS.filter((x) => x !== NEW_PATH) };
    const out = build([], [], p, { currentPaths: shrunk });
    expect(out.schemaPropertiesPending).toEqual({ Db: [NEW_PATH] });
    expect(out.schemaPropertyPaths?.[CLUSTER]).toContain(NEW_PATH); // the union keeps it
    // back in the schema and still uncaptured -> still pending; captured -> cleared
    expect(build([undeclared()], [], p).schemaPropertiesPending).toEqual({ Db: [NEW_PATH] });
    expect(build([undeclared()], [entry()], p).schemaPropertiesPending).toBeUndefined();
  });

  it('T4: a gained top-level name with nested paths pends only through the top-level rule', () => {
    const out = buildSchemaProperties(
      { [CLUSTER]: [...TOP, 'Brand'] },
      [undeclared({ path: 'Brand.Sub' })],
      [],
      baseline(),
      {
        typeByLogical: TYPES,
        complete: ['Db'],
        currentPaths: { [CLUSTER]: [...NEW_PATHS, 'Brand.Sub'] },
      }
    );
    expect(out.schemaPropertiesPending).toEqual({ Db: ['Brand.Sub'] });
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
  // Doubling the whole input (resources and their findings, recorded entries, the stamp and
  // current-schema sizes, and one HOT resource whose findings and pending list both grow)
  // must roughly double the time. A per-finding scan of the stamp, the current schema,
  // `recorded` or a resource's pending list multiplies two doubled sizes, so it shows up as
  // ~4x; the bound is 3x on the fastest of several runs, plus an absolute bound on the small
  // case, which a scan that grows slower than that still exceeds.
  const fixture = (k: number) => {
    const TYPES = 5;
    const STAMP = 2000 * k;
    const HOT = 1000 * k;
    const stamped: Record<string, string[]> = {};
    const now: Record<string, string[]> = {};
    const stampedPaths: Record<string, string[]> = {};
    const nowPaths: Record<string, string[]> = {};
    for (let t = 0; t < TYPES; t++) {
      const type = `AWS::Perf::T${t}`;
      stamped[type] = Array.from({ length: STAMP }, (_, i) => `P${i}`);
      now[type] = [...stamped[type], 'Added'];
      stampedPaths[type] = Array.from({ length: STAMP }, (_, i) => `P${i}.*.Leaf${i}`);
      nowPaths[type] = [...stampedPaths[type], 'P1.NewSub'];
    }
    const findings: Finding[] = [];
    const recorded: RecordedEntry[] = [];
    const complete: string[] = [];
    const pending: Record<string, string[]> = {};
    for (let r = 0; r < 500 * k; r++) {
      const logicalId = `R${r}`;
      const resourceType = `AWS::Perf::T${r % TYPES}`;
      complete.push(logicalId);
      pending[logicalId] = Array.from({ length: 20 }, (_, i) => `P${i}[Key=p].Leaf${i}`);
      for (let i = 0; i < 20; i++) {
        const path = i === 0 ? 'P1.NewSub.X' : `P${STAMP - 1 - i}[Key=k${i}].Leaf${i}`;
        findings.push({ tier: 'undeclared', logicalId, resourceType, path, actual: i });
        if (i % 2 === 1) recorded.push({ logicalId, resourceType, path, value: i });
      }
    }
    // the HOT resource: HOT findings against HOT pending entries under the same property
    complete.push('Hot');
    pending.Hot = Array.from({ length: HOT }, (_, i) => `P2[Key=h${i}].Leaf2`);
    for (let i = 0; i < HOT; i++)
      findings.push({
        tier: 'undeclared',
        logicalId: 'Hot',
        resourceType: 'AWS::Perf::T0',
        path: `P2[Key=x${i}].Leaf2`,
        actual: i,
      });
    const b = baseline({
      recorded,
      completeResources: complete,
      schemaProperties: stamped,
      schemaPropertyPaths: stampedPaths,
      schemaPropertiesPending: pending,
    });
    const opts = { currentSchemaProperties: now, currentSchemaPropertyPaths: nowPaths };
    return { findings, b, opts };
  };
  const fastest = (k: number): { ms: number; out: Finding[] } => {
    const { findings, b, opts } = fixture(k);
    let best = Infinity;
    let out: Finding[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      out = applyBaseline(findings, b, opts);
      best = Math.min(best, performance.now() - t0);
    }
    return { ms: best, out };
  };

  it('doubling the stack and the schema at most ~doubles the time', () => {
    fastest(1); // warm up
    const one = fastest(1);
    const two = fastest(2);
    expect(one.out.filter((f) => f.newSchemaProperty).length).toBe(500);
    expect(two.out).toHaveLength(10_000 + 2000); // the recorded half is suppressed
    expect(two.ms).toBeLessThan(2000);
    expect(two.ms / one.ms).toBeLessThan(3);
    // absolute bound on the small case (~15 ms measured; a per-finding scan of `recorded`
    // measured ~80 ms), with margin for a slower CI host
    expect(one.ms).toBeLessThan(60);
  });
});
