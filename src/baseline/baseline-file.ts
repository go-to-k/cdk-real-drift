// Undeclared entry differs = drift; no entry = drift only if resource is in completeResources,
// else unrecorded. File existence alone decides nothing.

import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { deepEqual } from '../diff/drift-calculator.js';
import { FREE_FORM_MAP_PARENTS, stripCcApiAwsManagedFields } from '../normalize/cc-api-strip.js';
import { KNOWN_DEFAULTS } from '../normalize/noise.js';
import { canonicalizeBaselineForCompare, canonicalizeForCompare } from '../normalize/pipeline.js';
import {
  isRedactedHashSentinel,
  isRedactedPath,
  redactedHashOf,
  redactedHashSentinel,
  stableValueHash,
} from '../report/redact.js';
import type { ArrayDelta, Finding } from '../types.js';
import { SCHEMA_PATH_BOUNDARY } from '../schema/schema-strip.js';

export interface RecordedEntry {
  logicalId: string;
  resourceType: string;
  path: string;
  value: unknown;
}

export interface ObservedDefaultEntry {
  logicalId: string;
  resourceType: string;
  path: string;
}

// Keep curated, not blanket: CC read shapes fluctuate across handler versions. Add only paths
// stable on a clean resource; restore value is the KNOWN_DEFAULTS pin.
export const OBSERVED_DEFAULT_TRACKED_PATHS: Record<string, readonly string[]> = {
  'AWS::S3::Bucket': ['PublicAccessBlockConfiguration'],
};

export interface BaselineFile {
  schemaVersion: 1 | 2;
  stackName: string;
  region: string;
  accountId: string;
  capturedAt: string;
  templateHash: string;
  recorded: RecordedEntry[];
  // Monotonic except for ignored, never-recorded undeclared values: declining to record a newly
  // appeared value must not demote the resource.
  completeResources?: string[];
  recordedPhysicalIds?: Record<string, string>;
  // Declared-source fingerprint per recordedKey: a changed source means an IaC redeploy (hash is
  // void); an out-of-band swap leaves it unchanged.
  recordedSourceFingerprints?: Record<string, string>;
  observedDefaults?: ObservedDefaultEntry[];
  // enumeratedParents is deliberately not monotonic: a failed scan or unendorsed child drops the
  // marker.
  enumeratedParents?: EnumeratedParentEntry[];
  // schemaProperties: stamp only an actually fetched schema, never the empty DescribeType-failure
  // fallback.
  schemaProperties?: Record<string, string[]>;
  // Legacy, read-only: accepted on load, never written.
  schemaPropertiesPending?: Record<string, string[]>;
  // Nested paths: dotted, `*` for an array item, `<path>.**` marks a boundary.
  schemaPropertyPaths?: Record<string, string[]>;
}

export interface EnumeratedParentEntry {
  logicalId: string;
  resourceType: string;
}

const KNOWN_BASELINE_KEYS = new Set<string>([
  'schemaVersion',
  'stackName',
  'region',
  'accountId',
  'capturedAt',
  'templateHash',
  'recorded',
  'completeResources',
  'recordedPhysicalIds',
  'recordedSourceFingerprints',
  'observedDefaults',
  'enumeratedParents',
  'schemaProperties',
  'schemaPropertiesPending',
  'schemaPropertyPaths',
]);
const KNOWN_RECORDED_ENTRY_KEYS = new Set<string>(['logicalId', 'resourceType', 'path', 'value']);

// Windows resolves these base names (before the first dot, any case) to devices, even with an
// extension.
const RESERVED_DOS_DEVICE_NAMES = new Set<string>([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`),
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`),
]);

// Appending `_` stays collision-free because CloudFormation stack names cannot contain `_`.
export function sanitizeStackNameComponent(stackName: string): string {
  const firstDot = stackName.indexOf('.');
  const base = firstDot === -1 ? stackName : stackName.slice(0, firstDot);
  const rest = firstDot === -1 ? '' : stackName.slice(firstDot);
  if (RESERVED_DOS_DEVICE_NAMES.has(base.toUpperCase())) return `${base}_${rest}`;
  return stackName;
}

export function baselinePath(stackName: string, accountId: string, region: string): string {
  return `.cdkrd/baselines/${sanitizeStackNameComponent(stackName)}.${accountId}.${region}.json`;
}

export function hashTemplate(rawTemplate: string): string {
  return 'sha256:' + createHash('sha256').update(rawTemplate).digest('hex');
}

export async function loadBaseline(
  stackName: string,
  accountId: string,
  region: string
): Promise<BaselineFile | undefined> {
  let raw: string;
  try {
    raw = await readFile(baselinePath(stackName, accountId, region), 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw e;
  }
  const path = baselinePath(stackName, accountId, region);
  let parsed: BaselineFile & { accepted?: RecordedEntry[] };
  try {
    parsed = JSON.parse(raw) as BaselineFile & { accepted?: RecordedEntry[] };
  } catch (e) {
    const detail = (e as Error).message;
    const conflict = /^(<{7}|={7}|>{7})/m.test(raw)
      ? ' — looks like an unresolved git merge conflict (resolve the <<<<<<< / ======= / >>>>>>> markers)'
      : '';
    throw new Error(
      `baseline file ${path} is not valid JSON (corrupt or partially written): ${detail}${conflict} ` +
        `(delete or \`git restore\` the file to reset, then re-run \`cdkrd record\`)`
    );
  }
  if (parsed === null || typeof parsed !== 'object')
    throw new Error(`baseline file ${path} is malformed: root is not an object`);
  if (parsed.stackName && parsed.stackName !== stackName)
    throw new Error(
      `baseline file ${path} was captured for stack ${parsed.stackName}, but it was loaded as stack ${stackName} ` +
        '(the file was likely copied or renamed to the wrong path, or a case-insensitive filesystem collided two ' +
        "stacks onto one file). Baselines are per-stack — run `cdkrd record` to write this stack's own baseline " +
        'file, or restore the correct file from git.'
    );
  if (parsed.region && parsed.region !== region)
    throw new Error(
      `baseline file ${path} was captured in region ${parsed.region}, but the current region is ${region} ` +
        '(the file was likely copied or renamed to the wrong region path). Baselines are per-region — ' +
        "run `cdkrd record` to write this region's own baseline file, or restore the correct file from git."
    );
  if (parsed.recorded === undefined && parsed.accepted !== undefined)
    parsed.recorded = parsed.accepted;
  delete parsed.accepted;
  if (parsed.schemaVersion !== undefined && typeof parsed.schemaVersion !== 'number')
    throw new Error(
      `baseline file ${path} has a non-numeric schemaVersion (${JSON.stringify(parsed.schemaVersion)}); it is malformed (corrupt or hand-edited)`
    );
  if (typeof parsed.schemaVersion === 'number' && parsed.schemaVersion > 2)
    throw new Error(
      `baseline file ${path} was written by a newer cdkrd (schemaVersion ${parsed.schemaVersion}); upgrade cdkrd`
    );
  if (!Array.isArray(parsed.recorded))
    throw new Error(`baseline file ${path} is malformed: \`recorded\` is missing or not an array`);
  const unknownTop = Object.keys(parsed).filter((k) => !KNOWN_BASELINE_KEYS.has(k));
  if (unknownTop.length > 0)
    throw new Error(
      `baseline file ${path}: unknown key(s) ${unknownTop.map((k) => `"${k}"`).join(', ')} — known keys: ${[...KNOWN_BASELINE_KEYS].map((k) => `"${k}"`).join(', ')} (a typo silently disables detection; correct or remove it)`
    );
  parsed.recorded.forEach((entry, i) => validateRecordedEntry(entry, i, path));
  validateRecordedUniqueness(parsed.recorded, path);
  validateCompleteResources(parsed.completeResources, path);
  validateRecordedPhysicalIds(parsed.recordedPhysicalIds, path);
  validateRecordedSourceFingerprints(parsed.recordedSourceFingerprints, path);
  validateObservedDefaults(parsed.observedDefaults, path);
  validateEnumeratedParents(parsed.enumeratedParents, path);
  validateSchemaProperties(parsed.schemaProperties, path, 'schemaProperties', 'resourceType');
  validateSchemaProperties(
    parsed.schemaPropertiesPending,
    path,
    'schemaPropertiesPending',
    'logicalId'
  );
  validateSchemaProperties(parsed.schemaPropertyPaths, path, 'schemaPropertyPaths', 'resourceType');
  return parsed;
}

function validateRecordedEntry(entry: unknown, index: number, path: string): void {
  const at = `baseline file ${path}: \`recorded\`[${index}]`;
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
    throw new Error(`${at} must be an object { logicalId, resourceType, path, value }`);
  const obj = entry as Record<string, unknown>;
  for (const k of ['logicalId', 'resourceType', 'path'] as const)
    if (typeof obj[k] !== 'string')
      throw new Error(`${at}: "${k}" is required and must be a string`);
  const unknown = Object.keys(obj).filter((k) => !KNOWN_RECORDED_ENTRY_KEYS.has(k));
  if (unknown.length > 0)
    throw new Error(
      `${at}: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: "logicalId", "resourceType", "path", "value" (a typo'd "value" false-flags confirmed drift)`
    );
  // `value` must be present (null is valid): absence is indistinguishable from a typo'd key.
  if (!('value' in obj))
    throw new Error(`${at}: "value" is required (use null for an empty value)`);
}

function validateRecordedUniqueness(recorded: RecordedEntry[], path: string): void {
  const seen = new Set<string>();
  recorded.forEach((entry, i) => {
    const key = JSON.stringify([entry.logicalId, entry.path, entry.resourceType]);
    if (seen.has(key))
      throw new Error(
        `baseline file ${path}: \`recorded\`[${i}] is a duplicate of an earlier entry with the same ` +
          `identity (logicalId=${JSON.stringify(entry.logicalId)}, path=${JSON.stringify(entry.path)}, ` +
          `resourceType=${JSON.stringify(entry.resourceType)}). Two recorded entries with the same identity ` +
          'are ambiguous (a bad merge or hand-edit) — remove the stale one, or restore the correct file from git.'
      );
    seen.add(key);
  });
}

function validateCompleteResources(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`completeResources\``;
  if (!Array.isArray(value)) throw new Error(`${at} must be an array of strings`);
  value.forEach((v, i) => {
    if (typeof v !== 'string') throw new Error(`${at}[${i}] must be a string`);
  });
}

function validateRecordedPhysicalIds(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`recordedPhysicalIds\``;
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object mapping logicalId to physical id`);
  for (const [key, v] of Object.entries(value as Record<string, unknown>))
    if (typeof v !== 'string') throw new Error(`${at}: "${key}" must map to a string`);
}

function validateRecordedSourceFingerprints(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`recordedSourceFingerprints\``;
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object mapping "<logicalId>::<path>" to a fingerprint`);
  for (const [key, v] of Object.entries(value as Record<string, unknown>))
    if (typeof v !== 'string') throw new Error(`${at}: "${key}" must map to a string`);
}

function validateObservedDefaults(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`observedDefaults\``;
  if (!Array.isArray(value))
    throw new Error(`${at} must be an array of { logicalId, resourceType, path }`);
  value.forEach((entry, i) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      throw new Error(`${at}[${i}] must be an object { logicalId, resourceType, path }`);
    const obj = entry as Record<string, unknown>;
    for (const k of ['logicalId', 'resourceType', 'path'] as const)
      if (typeof obj[k] !== 'string')
        throw new Error(`${at}[${i}]: "${k}" is required and must be a string`);
    const unknown = Object.keys(obj).filter(
      (k) => k !== 'logicalId' && k !== 'resourceType' && k !== 'path'
    );
    if (unknown.length > 0)
      throw new Error(
        `${at}[${i}]: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: "logicalId", "resourceType", "path"`
      );
  });
}

function validateEnumeratedParents(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`enumeratedParents\``;
  if (!Array.isArray(value))
    throw new Error(`${at} must be an array of { logicalId, resourceType }`);
  value.forEach((entry, i) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
      throw new Error(`${at}[${i}] must be an object { logicalId, resourceType }`);
    const obj = entry as Record<string, unknown>;
    for (const k of ['logicalId', 'resourceType'] as const)
      if (typeof obj[k] !== 'string')
        throw new Error(`${at}[${i}]: "${k}" is required and must be a string`);
    const unknown = Object.keys(obj).filter((k) => k !== 'logicalId' && k !== 'resourceType');
    if (unknown.length > 0)
      throw new Error(
        `${at}[${i}]: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: "logicalId", "resourceType"`
      );
  });
}

function validateSchemaProperties(
  value: unknown,
  path: string,
  field: 'schemaProperties' | 'schemaPropertiesPending' | 'schemaPropertyPaths',
  keyName: 'resourceType' | 'logicalId'
): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`${field}\``;
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object mapping ${keyName} to an array of property names`);
  for (const [type, names] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(names)) throw new Error(`${at}: "${type}" must map to an array of strings`);
    names.forEach((n, i) => {
      if (typeof n !== 'string') throw new Error(`${at}: "${type}"[${i}] must be a string`);
    });
  }
}

function sortRecorded(recorded: RecordedEntry[]): RecordedEntry[] {
  return [...recorded].sort(
    (a, b) =>
      (a.logicalId < b.logicalId ? -1 : a.logicalId > b.logicalId ? 1 : 0) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  );
}

/**
 * Include zero-entry complete resources: without their ids an out-of-band replacement reads as
 * false drift.
 */
function sortedPhysicalIds(
  ids: Record<string, string>,
  recorded: RecordedEntry[],
  complete: string[]
): Record<string, string> {
  const persist = new Set([...recorded.map((e) => e.logicalId), ...complete]);
  const out: Record<string, string> = {};
  for (const key of Object.keys(ids).sort())
    if (persist.has(key) && ids[key] !== undefined) out[key] = ids[key];
  return out;
}

function sortedSourceFingerprints(
  fps: Record<string, string>,
  recorded: RecordedEntry[]
): Record<string, string> {
  const persist = new Set(recorded.map((e) => recordedKey(e)));
  const out: Record<string, string> = {};
  for (const key of Object.keys(fps).sort())
    if (persist.has(key) && fps[key] !== undefined) out[key] = fps[key];
  return out;
}

function sortedSchemaProperties(m: Record<string, string[]>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const type of Object.keys(m).sort()) out[type] = [...new Set(m[type])].sort();
  return out;
}

export async function writeBaselineFile(b: BaselineFile): Promise<string> {
  const p = baselinePath(b.stackName, b.accountId, b.region);
  await mkdir(dirname(p), { recursive: true });
  const {
    schemaProperties,
    schemaPropertiesPending: _legacyPending,
    schemaPropertyPaths,
    ...rest
  } = b;
  const stable: BaselineFile = {
    ...rest,
    recorded: sortRecorded(b.recorded),
    ...(b.completeResources ? { completeResources: [...b.completeResources].sort() } : {}),
    ...(b.recordedPhysicalIds
      ? {
          recordedPhysicalIds: sortedPhysicalIds(
            b.recordedPhysicalIds,
            b.recorded,
            b.completeResources ?? []
          ),
        }
      : {}),
    ...(b.recordedSourceFingerprints
      ? {
          recordedSourceFingerprints: sortedSourceFingerprints(
            b.recordedSourceFingerprints,
            b.recorded
          ),
        }
      : {}),
    ...(b.observedDefaults && b.observedDefaults.length > 0
      ? {
          observedDefaults: [...b.observedDefaults].sort(
            (a, c) =>
              (a.logicalId < c.logicalId ? -1 : a.logicalId > c.logicalId ? 1 : 0) ||
              (a.path < c.path ? -1 : a.path > c.path ? 1 : 0)
          ),
        }
      : {}),
    ...(b.enumeratedParents && b.enumeratedParents.length > 0
      ? {
          enumeratedParents: [...b.enumeratedParents].sort(
            (a, c) =>
              (a.logicalId < c.logicalId ? -1 : a.logicalId > c.logicalId ? 1 : 0) ||
              (a.resourceType < c.resourceType ? -1 : a.resourceType > c.resourceType ? 1 : 0)
          ),
        }
      : {}),
    ...(schemaProperties && Object.keys(schemaProperties).length > 0
      ? { schemaProperties: sortedSchemaProperties(schemaProperties) }
      : {}),
    ...(schemaPropertyPaths && Object.keys(schemaPropertyPaths).length > 0
      ? { schemaPropertyPaths: sortedSchemaProperties(schemaPropertyPaths) }
      : {}),
  };
  await writeFile(p, JSON.stringify(stable, null, 2) + '\n', 'utf8');
  return p;
}

/**
 * An ignored, never-recorded undeclared value demotes completeness, so removing the ignore rule
 * returns it to unrecorded, not "appeared" drift.
 */
export function computeCompleteResources(
  allLogicalIds: string[],
  findings: Finding[],
  recorded: RecordedEntry[],
  previousComplete: string[] = []
): string[] {
  const recordedKeys = new Set(recorded.map(recordedKey));
  const blocked = new Set<string>();
  const blockedByIgnore = new Set<string>();
  for (const f of findings) {
    // Write-only and compare-only readGaps must not block completeness; every other readGap must.
    if (
      f.tier === 'skipped' ||
      f.tier === 'deleted' ||
      (f.tier === 'readGap' && !f.writeOnly && !f.compareOnly)
    )
      blocked.add(f.logicalId);
    if (f.tier === 'undeclared' && !recordedKeys.has(recordedKey(f))) blocked.add(f.logicalId);
    // Only originally-undeclared ignored values demote: declared paths are never in `recorded`.
    if (f.tier === 'ignored' && f.ignoredFrom === 'undeclared' && !recordedKeys.has(recordedKey(f)))
      blockedByIgnore.add(f.logicalId);
  }
  const all = new Set(allLogicalIds);
  const complete = new Set(
    previousComplete.filter((id) => all.has(id) && !blockedByIgnore.has(id))
  );
  for (const id of allLogicalIds)
    if (!blocked.has(id) && !blockedByIgnore.has(id)) complete.add(id);
  return [...complete].sort();
}

export async function writeBaseline(
  stackName: string,
  region: string,
  accountId: string,
  findings: Finding[],
  rawTemplate: string,
  recorded: RecordedEntry[] = buildRecorded(findings),
  opts: {
    allLogicalIds?: string[] | undefined;
    previous?: BaselineFile | undefined;
    physicalIdByLogical?: Map<string, string> | undefined;
    declaredByLogical?: Map<string, Record<string, unknown>> | undefined;
    enumeratedParents?: EnumeratedParentEntry[] | undefined;
    schemaProperties?: Record<string, string[]> | undefined;
    schemaPropertyPaths?: Record<string, string[]> | undefined;
    templateTypeByLogical?: ReadonlyMap<string, string> | undefined;
  } = {}
): Promise<{ path: string; count: number }> {
  const allIds = opts.allLogicalIds ?? [
    ...new Set([...findings.map((f) => f.logicalId), ...recorded.map((a) => a.logicalId)]),
  ];
  const completeResources = computeCompleteResources(
    allIds,
    findings,
    recorded,
    opts.previous?.completeResources ?? []
  );
  const path = await writeBaselineFile({
    schemaVersion: 2,
    stackName,
    region,
    accountId,
    capturedAt: new Date().toISOString(),
    templateHash: hashTemplate(rawTemplate),
    recorded,
    completeResources,
    ...buildRecordedPhysicalIds(
      recorded,
      completeResources,
      opts.physicalIdByLogical,
      opts.previous
    ),
    ...buildRecordedSourceFingerprints(recorded, opts.declaredByLogical, opts.previous),
    ...buildObservedDefaults(findings, opts.previous),
    ...buildEnumeratedParents(opts.enumeratedParents, findings, recorded),
    ...buildSchemaProperties(opts.schemaProperties, opts.previous, {
      typeByLogical: opts.templateTypeByLogical,
      currentPaths: opts.schemaPropertyPaths,
    }),
  });
  return { path, count: recorded.length };
}

/**
 * Demote parents with a present but unrecorded added child, else it later confirms as "appeared
 * since record".
 */
export function buildEnumeratedParents(
  candidates: EnumeratedParentEntry[] | undefined,
  findings: Finding[],
  recorded: RecordedEntry[]
): { enumeratedParents?: EnumeratedParentEntry[] } {
  if (!candidates || candidates.length === 0) return {};
  const recordedKeys = new Set(recorded.map(recordedKey));
  const blocked = new Set<string>();
  for (const f of findings) {
    if (f.tier !== 'added' || f.parentLogicalId === undefined) continue;
    if (!recordedKeys.has(recordedKey({ logicalId: f.logicalId, path: f.path })))
      blocked.add(`${f.parentLogicalId}\0${f.parentResourceType}`);
  }
  const out = candidates
    .filter((p) => !blocked.has(`${p.logicalId}\0${p.resourceType}`))
    .sort(
      (a, c) =>
        (a.logicalId < c.logicalId ? -1 : a.logicalId > c.logicalId ? 1 : 0) ||
        (a.resourceType < c.resourceType ? -1 : a.resourceType > c.resourceType ? 1 : 0)
    );
  return out.length > 0 ? { enumeratedParents: out } : {};
}

function pathTokens(path: string): string[] {
  return [...path.matchAll(/\[[^\]]*\]|[^.[\]]+/g)].map((m) => m[0]);
}

export function toSchemaPath(path: string): string {
  return pathTokens(path)
    .map((t) => (t.startsWith('[') ? '*' : t))
    .join('.');
}

function schemaPathPrefixes(schemaPath: string): string[] {
  const out: string[] = [];
  let i = schemaPath.indexOf('.');
  while (i !== -1) {
    out.push(schemaPath.slice(0, i));
    i = schemaPath.indexOf('.', i + 1);
  }
  out.push(schemaPath);
  return out;
}

// Own properties only: a logicalId such as `constructor` must not read a prototype member.
function ownEntry<T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

// Union with the previous stamp: a property briefly dropped from a schema is not new when it
// returns.
function unionStamp(
  prev: Readonly<Record<string, string[]>>,
  current: Readonly<Record<string, string[]>> | undefined,
  inTemplate: (type: string) => boolean
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [type, list] of Object.entries(prev))
    if (!ownEntry(current, type) && inTemplate(type)) out[type] = [...list];
  for (const [type, list] of Object.entries(current ?? {}))
    out[type] = [...new Set([...(ownEntry(prev, type) ?? []), ...list])].sort();
  return out;
}

export function buildSchemaProperties(
  current: Record<string, string[]> | undefined,
  previous: BaselineFile | undefined,
  opts: {
    typeByLogical?: ReadonlyMap<string, string> | undefined;
    currentPaths?: Record<string, string[]> | undefined;
  } = {}
): {
  schemaProperties?: Record<string, string[]>;
  schemaPropertyPaths?: Record<string, string[]>;
} {
  const templateTypes =
    opts.typeByLogical === undefined ? undefined : new Set(opts.typeByLogical.values());
  const inTemplate = (type: string): boolean =>
    templateTypes === undefined || templateTypes.has(type);
  const stamp = unionStamp(previous?.schemaProperties ?? {}, current, inTemplate);
  const pathStamp = unionStamp(previous?.schemaPropertyPaths ?? {}, opts.currentPaths, inTemplate);
  return {
    ...(Object.keys(stamp).length > 0 && { schemaProperties: stamp }),
    ...(Object.keys(pathStamp).length > 0 && { schemaPropertyPaths: pathStamp }),
  };
}

export function buildObservedDefaults(
  findings: Finding[],
  previous: BaselineFile | undefined
): { observedDefaults?: ObservedDefaultEntry[] } {
  const out: ObservedDefaultEntry[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    if (f.tier !== 'atDefault') continue;
    if (!OBSERVED_DEFAULT_TRACKED_PATHS[f.resourceType]?.includes(f.path)) continue;
    const key = `${f.logicalId}\0${f.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ logicalId: f.logicalId, resourceType: f.resourceType, path: f.path });
  }
  const skipped = new Set(findings.filter((f) => f.tier === 'skipped').map((f) => f.logicalId));
  for (const o of previous?.observedDefaults ?? []) {
    const key = `${o.logicalId}\0${o.path}`;
    if (seen.has(key) || !skipped.has(o.logicalId)) continue;
    seen.add(key);
    out.push(o);
  }
  return out.length > 0 ? { observedDefaults: out } : {};
}

function buildRecordedPhysicalIds(
  recorded: RecordedEntry[],
  complete: string[],
  live: Map<string, string> | undefined,
  previous: BaselineFile | undefined
): { recordedPhysicalIds?: Record<string, string> } {
  const prior = previous?.recordedPhysicalIds ?? {};
  const out: Record<string, string> = {};
  for (const logicalId of new Set([...recorded.map((e) => e.logicalId), ...complete])) {
    const id = live?.get(logicalId) ?? prior[logicalId];
    if (id !== undefined) out[logicalId] = id;
  }
  return Object.keys(out).length > 0 ? { recordedPhysicalIds: out } : {};
}

export function checkBaselineAccount(
  baseline: BaselineFile,
  currentAccountId: string,
  stackName: string,
  warn: (s: string) => void = console.error
): void {
  if (!baseline.accountId) {
    warn(
      `note: ${stackName}: baseline has no accountId (older file) — it will be stamped on the next \`cdkrd record\`.`
    );
    return;
  }
  if (currentAccountId && baseline.accountId !== currentAccountId) {
    throw new Error(
      `baseline file for ${stackName} was captured in account ${baseline.accountId}, but the current account is ${currentAccountId} ` +
        '(the file was likely copied or renamed to the wrong account path). Baselines are per-account — ' +
        "run `cdkrd record` to write this account's own baseline file, or restore the correct file from git."
    );
  }
}

// Recorded despite `generated` tier: mutable out of band. Keep in sync with
// GENERATED_TOPLEVEL_PATHS and SYNTHETIC_READ_SIGNAL_PATHS.
const RECORDABLE_GENERATED_PATHS: Record<string, ReadonlySet<string>> = {
  'AWS::Lambda::Function': new Set(['CodeSha256']),
  'AWS::Glue::Job': new Set(['ScriptSha256']),
};
function isRecordableGenerated(f: Finding): boolean {
  return (
    f.tier === 'generated' && (RECORDABLE_GENERATED_PATHS[f.resourceType]?.has(f.path) ?? false)
  );
}

const RECORDABLE_GENERATED_SOURCE_PATHS: Record<
  string,
  Record<string, string | readonly string[]>
> = {
  'AWS::Lambda::Function': { CodeSha256: 'Code' },
  'AWS::Glue::Job': { ScriptSha256: 'Command.ScriptLocation' },
  'AWS::ElasticLoadBalancingV2::TrustStore': {
    CaCertificatesBundleSha256: [
      'CaCertificatesBundleS3Bucket',
      'CaCertificatesBundleS3Key',
      'CaCertificatesBundleS3ObjectVersion',
    ],
  },
};

function resolveDeclaredSourcePath(declared: Record<string, unknown>, sourcePath: string): unknown {
  let node: unknown = declared;
  for (const seg of pathSegments(sourcePath)) {
    node = descendDeclared(node, seg);
    if (node === undefined) return undefined;
  }
  return node;
}

export function declaredSourceFingerprint(
  resourceType: string,
  path: string,
  declared: Record<string, unknown> | undefined
): string | undefined {
  const sourcePath = RECORDABLE_GENERATED_SOURCE_PATHS[resourceType]?.[path];
  if (sourcePath === undefined || declared === undefined) return undefined;
  if (Array.isArray(sourcePath)) {
    const parts = sourcePath.map((sp) => resolveDeclaredSourcePath(declared, sp));
    if (parts.every((p) => p === undefined)) return undefined;
    return stableValueHash(parts);
  }
  const node = resolveDeclaredSourcePath(declared, sourcePath as string);
  return node === undefined ? undefined : stableValueHash(node);
}

export function sourceRedeployedKeys(
  baseline: BaselineFile,
  declaredByLogical: Map<string, Record<string, unknown>> | undefined
): Set<string> {
  const out = new Set<string>();
  const stored = baseline.recordedSourceFingerprints ?? {};
  for (const e of baseline.recorded) {
    const storedFp = stored[recordedKey(e)];
    if (storedFp === undefined) continue;
    const currentFp = declaredSourceFingerprint(
      e.resourceType,
      e.path,
      declaredByLogical?.get(e.logicalId)
    );
    if (currentFp !== undefined && currentFp !== storedFp) out.add(recordedKey(e));
  }
  return out;
}

// Lambda's expected hash comes from the deployed asset; Glue and TrustStore from the local asset,
// since their S3 object is the live artifact being checked.
export const DEPLOYED_SOURCE_VERIFIABLE: Readonly<Record<string, string>> = {
  'AWS::Lambda::Function': 'CodeSha256',
  'AWS::Glue::Job': 'ScriptSha256',
  'AWS::ElasticLoadBalancingV2::TrustStore': 'CaCertificatesBundleSha256',
};

/**
 * A value carried forward unchanged keeps its previous fingerprint; re-stamping would pair an old
 * hash with a new template.
 */
export function buildRecordedSourceFingerprints(
  recorded: RecordedEntry[],
  declaredByLogical: Map<string, Record<string, unknown>> | undefined,
  previous: BaselineFile | undefined
): { recordedSourceFingerprints?: Record<string, string> } {
  const out: Record<string, string> = {};
  for (const e of recorded) {
    if (RECORDABLE_GENERATED_SOURCE_PATHS[e.resourceType]?.[e.path] === undefined) continue;
    const key = recordedKey(e);
    const prevFp = previous?.recordedSourceFingerprints?.[key];
    const prevEntry = previous?.recorded.find(
      (a) => a.logicalId === e.logicalId && a.path === e.path && a.resourceType === e.resourceType
    );
    const carriedUnchanged =
      prevFp !== undefined && prevEntry !== undefined && deepEqual(prevEntry.value, e.value);
    const fp = carriedUnchanged
      ? prevFp
      : (declaredSourceFingerprint(e.resourceType, e.path, declaredByLogical?.get(e.logicalId)) ??
        prevFp);
    if (fp !== undefined) out[key] = fp;
  }
  return Object.keys(out).length > 0 ? { recordedSourceFingerprints: out } : {};
}

export function buildRecorded(findings: Finding[]): RecordedEntry[] {
  return (
    findings
      .filter((f) => f.tier === 'undeclared' || f.tier === 'added' || isRecordableGenerated(f))
      // An `added` resource with modelReadFailed has only an identity snippet as `actual`; never
      // snapshot it.
      .filter((f) => !f.modelReadFailed)
      .map((f) => ({
        logicalId: f.logicalId,
        resourceType: f.resourceType,
        path: f.path,
        // Never write secrets to the git-committed baseline: store a hash of the canonicalized
        // value, matching the compare path.
        value: isRedactedPath(f.resourceType, f.path)
          ? redactedHashSentinel(canonicalizeBaselineForCompare(f.actual, f.resourceType))
          : f.actual,
      }))
  );
}

export function recordedKey(e: { logicalId: string; path: string }): string {
  return `${e.logicalId}::${e.path}`;
}

/**
 * writeBaseline fully replaces `recorded`, so entries for unread resources must be carried forward
 * or they are lost.
 */
export function carryForwardUnreadable(
  recorded: RecordedEntry[],
  existing: BaselineFile | undefined,
  findings: Finding[]
): RecordedEntry[] {
  const prior = existing?.recorded;
  if (!prior || prior.length === 0) return recorded;
  const unreadable = new Set(
    findings.filter((f) => f.tier === 'skipped' || f.modelReadFailed).map((f) => f.logicalId)
  );
  if (unreadable.size === 0) return recorded;
  const present = new Set(recorded.map(recordedKey));
  // A failed enumeration emits `skipped` on the parent only, so also match added children by
  // parent id.
  const isUnread = (e: RecordedEntry): boolean => {
    if (unreadable.has(e.logicalId)) return true;
    const parent = addedChildParentLogicalId(e.logicalId);
    return parent !== undefined && unreadable.has(parent);
  };
  const preserved = prior.filter((e) => isUnread(e) && !present.has(recordedKey(e)));
  return preserved.length === 0 ? recorded : [...recorded, ...preserved];
}

/**
 * Ignored values are dropped by buildRecorded; carry their existing entries forward so un-ignoring
 * compares against the old snapshot.
 */
export function carryForwardIgnored(
  recorded: RecordedEntry[],
  existing: BaselineFile | undefined,
  findings: Finding[]
): RecordedEntry[] {
  const prior = existing?.recorded;
  if (!prior || prior.length === 0) return recorded;
  const ignoredKeys = new Set(
    findings.filter((f) => f.tier === 'ignored').map((f) => recordedKey(f))
  );
  if (ignoredKeys.size === 0) return recorded;
  const present = new Set(recorded.map(recordedKey));
  const preserved = prior.filter(
    (e) => ignoredKeys.has(recordedKey(e)) && !present.has(recordedKey(e))
  );
  return preserved.length === 0 ? recorded : [...recorded, ...preserved];
}

/**
 * Canonicalize both sides identically, including the canonical-JSON array sort, or equal values
 * never match.
 */
// `path` seeds free-form-map detection so user keys such as `CreatedBy` are not stripped as
// AWS-managed.
export function baselineValueMatches(
  baselineValue: unknown,
  currentCanonicalValue: unknown,
  resourceType?: string,
  path?: string
): boolean {
  if (isRedactedHashSentinel(baselineValue) || isRedactedHashSentinel(currentCanonicalValue)) {
    const asHash = (v: unknown): string =>
      redactedHashOf(
        isRedactedHashSentinel(v) ? v : canonicalizeBaselineForCompare(v, resourceType, path)
      );
    return asHash(baselineValue) === asHash(currentCanonicalValue);
  }
  return deepEqual(
    canonicalizeBaselineForCompare(baselineValue, resourceType, path),
    canonicalizeBaselineForCompare(currentCanonicalValue, resourceType, path)
  );
}

// Display-only, so wider than classify's IDENTITY_FIELDS, which gate canonicalization and must
// stay corpus-validated.
const DELTA_IDENTITY_FIELDS = ['Key', 'Id', 'AttributeName', 'IndexName', 'PolicyName', 'Name'];

const isPlainObjectArray = (arr: unknown[]): boolean =>
  arr.length > 0 && arr.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x));

function deltaIdentityField(a: unknown[], b: unknown[]): string | undefined {
  if (!isPlainObjectArray(a) || !isPlainObjectArray(b)) return undefined;
  return DELTA_IDENTITY_FIELDS.find((f) => {
    const idsOf = (arr: unknown[]): string[] =>
      arr
        .map((x) => (x as Record<string, unknown>)[f])
        .filter((v): v is string => typeof v === 'string');
    const ia = idsOf(a);
    const ib = idsOf(b);
    return (
      ia.length === a.length &&
      ib.length === b.length &&
      new Set(ia).size === ia.length &&
      new Set(ib).size === ib.length
    );
  });
}

export function identityArrayDelta(recordedVal: unknown, liveVal: unknown): ArrayDelta | undefined {
  if (!Array.isArray(recordedVal) || !Array.isArray(liveVal)) return undefined;
  const idf = deltaIdentityField(recordedVal, liveVal);
  if (!idf) return undefined;
  const byId = (arr: unknown[]): Map<string, unknown> =>
    new Map(arr.map((x) => [String((x as Record<string, unknown>)[idf]), x]));
  const rec = byId(recordedVal);
  const live = byId(liveVal);
  const added: ArrayDelta['added'] = [];
  const changed: ArrayDelta['changed'] = [];
  const removed: ArrayDelta['removed'] = [];
  for (const [id, v] of live) {
    if (!rec.has(id)) added.push({ id, value: v });
    else if (!deepEqual(rec.get(id), v)) changed.push({ id, recorded: rec.get(id), actual: v });
  }
  for (const [id, v] of rec) if (!live.has(id)) removed.push({ id, value: v });
  if (added.length === 0 && changed.length === 0 && removed.length === 0) return undefined;
  return { identityField: idf, added, removed, changed };
}

export function splitRecordedByBaseline(
  recorded: RecordedEntry[],
  baseline: BaselineFile | undefined
): { unchanged: RecordedEntry[]; changed: RecordedEntry[] } {
  if (!baseline) return { unchanged: [], changed: [...recorded] };
  const unchanged: RecordedEntry[] = [];
  const changed: RecordedEntry[] = [];
  for (const entry of recorded) {
    const baselineEntry = baseline.recorded.find(
      (a) =>
        a.logicalId === entry.logicalId &&
        a.path === entry.path &&
        a.resourceType === entry.resourceType
    );
    if (
      baselineEntry &&
      baselineValueMatches(baselineEntry.value, entry.value, entry.resourceType, entry.path)
    )
      unchanged.push(entry);
    else changed.push(entry);
  }
  return { unchanged, changed };
}

export function recordedValueForChanged(
  entry: RecordedEntry,
  baseline: BaselineFile | undefined
): { hasRecorded: boolean; recordedValue: unknown } {
  const baselineEntry = baseline?.recorded.find(
    (a) =>
      a.logicalId === entry.logicalId &&
      a.path === entry.path &&
      a.resourceType === entry.resourceType
  );
  return baselineEntry
    ? { hasRecorded: true, recordedValue: baselineEntry.value }
    : { hasRecorded: false, recordedValue: undefined };
}

export function baselineOnlyEntries(
  recorded: RecordedEntry[],
  baseline: BaselineFile | undefined,
  findings: Finding[],
  opts: {
    declaredByLogical?: Map<string, Record<string, unknown>> | undefined;
    allLogicalIds?: Set<string> | string[] | undefined;
  } = {}
): RecordedEntry[] {
  if (!baseline || baseline.recorded.length === 0) return [];
  const present = new Set(recorded.map(recordedKey));
  const skippedOrUnread = new Set(
    findings.filter((f) => f.tier === 'skipped' || f.modelReadFailed).map((f) => f.logicalId)
  );
  const deletedLogical = new Set(
    findings.filter((f) => f.tier === 'deleted').map((f) => f.logicalId)
  );
  const currentLogicalIds =
    opts.allLogicalIds === undefined
      ? undefined
      : Array.isArray(opts.allLogicalIds)
        ? new Set(opts.allLogicalIds)
        : opts.allLogicalIds;
  return baseline.recorded.filter((e) => {
    if (e.path === '') return false;
    if (present.has(recordedKey(e))) return false;
    if (skippedOrUnread.has(e.logicalId)) return false;
    if (deletedLogical.has(e.logicalId)) return false;
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(e.logicalId)) return false;
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(e.logicalId), e.path)) return false;
    if (recordedPathIsNameStripped(e.path)) return false;
    return true;
  });
}

export function selectRecorded(findings: Finding[], selectedKeys: Set<string>): RecordedEntry[] {
  return buildRecorded(findings).filter((e) => selectedKeys.has(recordedKey(e)));
}

export interface ApplyBaselineOptions {
  declaredByLogical?: Map<string, Record<string, unknown>>;
  constructPathByLogical?: Map<string, string>;
  physicalIdByLogical?: Map<string, string>;
  allLogicalIds?: Set<string> | string[];
  currentSchemaProperties?: Record<string, readonly string[]> | undefined;
  currentSchemaPropertyPaths?: Record<string, readonly string[]> | undefined;
  warn?: (s: string) => void;
}

function pathSegments(path: string): string[] {
  return path
    .replace(/\[([^\]]*)\]/g, '.$1')
    .split('.')
    .filter((s) => s.length > 0);
}

// A key inside a free-form map (e.g. Environment.Variables.CreateTime) is user data, so its
// removal is real.
function recordedPathIsNameStripped(path: string): boolean {
  const segs = pathSegments(path);
  if (segs.length === 0) return false;
  const leaf = segs[segs.length - 1]!;
  if (/^\d+$/.test(leaf)) return false;
  const underFreeFormMap = segs.slice(0, -1).some((s) => FREE_FORM_MAP_PARENTS.has(s));
  if (underFreeFormMap) return false;
  const stripped = stripCcApiAwsManagedFields({ [leaf]: '__cdkrd_probe__' });
  return !(leaf in stripped);
}

// Child id is `parent/identifier`; CC identifiers may be `|`-composite, and the parent id never
// contains `/`.
function addedChildParentLogicalId(logicalId: string): string | undefined {
  const slash = logicalId.indexOf('/');
  return slash < 0 ? undefined : logicalId.slice(0, slash);
}

function addedChildIdentifier(logicalId: string): string | undefined {
  const slash = logicalId.indexOf('/');
  return slash < 0 ? undefined : logicalId.slice(slash + 1);
}

function addedChildWasAdopted(
  childLogicalId: string,
  physicalIdByLogical: Map<string, string> | undefined
): boolean {
  if (physicalIdByLogical === undefined || physicalIdByLogical.size === 0) return false;
  const identifier = addedChildIdentifier(childLogicalId);
  if (identifier === undefined) return false;
  const trailing = identifier.slice(identifier.lastIndexOf('|') + 1);
  for (const livePhysicalId of physicalIdByLogical.values()) {
    if (livePhysicalId === identifier || livePhysicalId === trailing) return true;
  }
  return false;
}

function descendDeclared(node: unknown, seg: string): unknown {
  if (node === null || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const el of node) {
      if (el !== null && typeof el === 'object' && !Array.isArray(el)) {
        for (const idf of DELTA_IDENTITY_FIELDS) {
          if (String((el as Record<string, unknown>)[idf]) === seg) return el;
        }
      }
    }
    const idx = Number(seg);
    return Number.isInteger(idx) && idx >= 0 && idx < node.length ? node[idx] : undefined;
  }
  return (node as Record<string, unknown>)[seg];
}

function declaredPathIsPromoted(
  declared: Record<string, unknown> | undefined,
  path: string
): boolean {
  if (declared === undefined) return false;
  let node: unknown = declared;
  for (const seg of pathSegments(path)) {
    if (node === null || typeof node !== 'object') return true;
    const next = descendDeclared(node, seg);
    if (next === undefined) return false;
    node = next;
  }
  return true;
}

export const NEW_SCHEMA_PROPERTY_NOTE =
  'new schema property, not yet recorded (AWS added it to the resource schema; the next record records it)';

function newSchemaPropertyTest(
  baseline: BaselineFile,
  current: Record<string, readonly string[]> | undefined,
  currentPaths: Record<string, readonly string[]> | undefined
): (f: Finding) => boolean {
  type Sets = {
    stamped: Set<string> | undefined;
    now: Set<string> | undefined;
    stampedPaths: Set<string> | undefined;
    nowPaths: Set<string> | undefined;
  };
  const toSet = (a: readonly string[] | undefined): Set<string> | undefined =>
    a === undefined ? undefined : new Set(a);
  const byType = new Map<string, Sets>();
  const typeSets = (type: string): Sets => {
    let t = byType.get(type);
    if (!t) {
      t = {
        stamped: toSet(ownEntry(baseline.schemaProperties, type)),
        now: toSet(ownEntry(current, type)),
        stampedPaths: toSet(ownEntry(baseline.schemaPropertyPaths, type)),
        nowPaths: toSet(ownEntry(currentPaths, type)),
      };
      byType.set(type, t);
    }
    return t;
  };
  const byLogical = new Map<string, Set<string>>();
  const legacyPending = (logicalId: string): Set<string> => {
    let set = byLogical.get(logicalId);
    if (!set) {
      set = new Set(ownEntry(baseline.schemaPropertiesPending, logicalId) ?? []);
      byLogical.set(logicalId, set);
    }
    return set;
  };
  const boundary = (s: Set<string> | undefined, p: string): boolean =>
    s !== undefined && s.has(`${p}.${SCHEMA_PATH_BOUNDARY}`);
  return (f) => {
    const t = typeSets(f.resourceType);
    if (t.stamped === undefined || t.now === undefined) return false;
    const schemaPath = toSchemaPath(f.path);
    const prefixes = schemaPathPrefixes(schemaPath);
    const prop = prefixes[0]!;
    if (!t.now.has(prop)) return false;
    if (!t.stamped.has(prop)) return true;
    if (t.stampedPaths !== undefined && t.nowPaths !== undefined && f.freeFormKey !== true)
      for (let i = 0; i < prefixes.length; i++) {
        const p = prefixes[i]!;
        if (i > 0 && t.nowPaths.has(p) && !t.stampedPaths.has(p)) return true;
        if (boundary(t.nowPaths, p) || boundary(t.stampedPaths, p)) break;
      }
    const pending = legacyPending(f.logicalId);
    if (pending.size === 0) return false;
    if (pending.has(f.path)) return true;
    for (let i = 0; i < f.path.length; i++) {
      const c = f.path[i];
      if ((c === '.' || c === '[') && pending.has(f.path.slice(0, i))) return true;
    }
    return false;
  };
}

export function applyBaseline(
  findings: Finding[],
  baseline: BaselineFile | undefined,
  opts: ApplyBaselineOptions = {}
): Finding[] {
  if (!baseline)
    return findings.map((f) =>
      f.tier === 'undeclared' || f.tier === 'added' ? { ...f, unrecorded: true } : f
    );
  const recorded = baseline.recorded;
  const complete = new Set(baseline.completeResources ?? []);
  const enumeratedParents = baseline.enumeratedParents ?? [];
  const isNewSchemaProperty = newSchemaPropertyTest(
    baseline,
    opts.currentSchemaProperties,
    opts.currentSchemaPropertyPaths
  );
  const kept: Finding[] = [];
  const currentLogicalIds =
    opts.allLogicalIds === undefined
      ? undefined
      : Array.isArray(opts.allLogicalIds)
        ? new Set(opts.allLogicalIds)
        : opts.allLogicalIds;
  const recordedPhysIds = baseline.recordedPhysicalIds ?? {};
  const replacedLogical = new Set<string>();
  for (const [logicalId, recordedId] of Object.entries(recordedPhysIds)) {
    const liveId = opts.physicalIdByLogical?.get(logicalId);
    if (liveId !== undefined && liveId !== recordedId) replacedLogical.add(logicalId);
  }
  const sourceRedeployedVoid = sourceRedeployedKeys(baseline, opts.declaredByLogical);
  const sourceSwapped = new Set<string>();
  const sourceVerified = new Set<string>();
  const liveTypeByLogical = new Map<string, string>();
  for (const f of findings) if (f.resourceType) liveTypeByLogical.set(f.logicalId, f.resourceType);
  const isTypeVoid = (e: { logicalId: string; resourceType: string }): boolean => {
    const liveType = liveTypeByLogical.get(e.logicalId);
    return liveType !== undefined && liveType !== e.resourceType;
  };
  // The key includes resourceType so a logicalId reused for a different type never matches
  // old-type entries.
  const entryKey = (logicalId: string, resourceType: string, path: string): string =>
    `${logicalId}\0${resourceType}\0${path}`;
  const entryByKey = new Map<string, RecordedEntry>();
  for (const a of recorded) {
    const k = entryKey(a.logicalId, a.resourceType, a.path);
    if (!entryByKey.has(k)) entryByKey.set(k, a);
  }
  const entryFor = (f: Finding): RecordedEntry | undefined =>
    entryByKey.get(entryKey(f.logicalId, f.resourceType, f.path));
  for (const stamped of findings) {
    const deployedSourceHash = stamped.deployedSourceHash;
    let f = stamped;
    if (deployedSourceHash !== undefined) {
      f = { ...stamped };
      delete f.deployedSourceHash;
    }
    if (f.tier === 'added') {
      const entry = entryFor(f);
      // `actual` is only an identity snippet here, so it cannot prove a change.
      if (f.modelReadFailed) {
        if (entry) continue;
        kept.push({ ...f, unrecorded: true });
        continue;
      }
      if (entry && baselineValueMatches(entry.value, f.actual, f.resourceType, f.path)) continue;
      if (entry) {
        kept.push({
          ...f,
          desired: canonicalizeForCompare(entry.value, f.resourceType),
          note: f.note ? `${f.note}; changed since record` : 'changed since record',
        });
        continue;
      }
      if (
        f.parentLogicalId !== undefined &&
        enumeratedParents.some(
          (ep) => ep.logicalId === f.parentLogicalId && ep.resourceType === f.parentResourceType
        )
      ) {
        kept.push({
          ...f,
          note: f.note ? `${f.note}; appeared since record` : 'appeared since record',
        });
        continue;
      }
      kept.push({ ...f, unrecorded: true });
      continue;
    }
    if (f.tier !== 'undeclared' && f.tier !== 'atDefault' && f.tier !== 'generated') {
      kept.push(f);
      continue;
    }
    const matched = replacedLogical.has(f.logicalId) ? undefined : entryFor(f);
    const sourceRedeployVoided =
      matched !== undefined && sourceRedeployedVoid.has(recordedKey(matched));
    if (matched !== undefined && sourceRedeployVoided && deployedSourceHash !== undefined) {
      if (f.actual === deployedSourceHash) {
        sourceVerified.add(recordedKey(matched));
        if (f.tier !== 'undeclared') kept.push(f);
      } else {
        sourceSwapped.add(recordedKey(matched));
        kept.push({
          ...f,
          tier: 'undeclared',
          desired: deployedSourceHash,
          note: 'differs from the content the template deploys (changed out of band since the last deploy of it)',
        });
      }
      continue;
    }
    // A voided `undeclared` hash (TrustStore) has no `generated` fold, so suppress it or it reads
    // as newly appeared drift.
    if (sourceRedeployVoided && f.tier === 'undeclared') continue;
    const entry = sourceRedeployVoided ? undefined : matched;
    if (entry && baselineValueMatches(entry.value, f.actual, f.resourceType, f.path)) continue;
    if (entry) {
      // A changed recorded value is drift even if now at the AWS default, so force tier
      // `undeclared`.
      const delta = identityArrayDelta(
        canonicalizeForCompare(entry.value, f.resourceType),
        f.actual
      );
      kept.push({
        ...f,
        tier: 'undeclared',
        desired: canonicalizeForCompare(entry.value, f.resourceType),
        ...(delta && { arrayDelta: delta }),
      });
      continue;
    }
    if (f.tier === 'atDefault' || f.tier === 'generated') {
      kept.push(f);
      continue;
    }
    if (complete.has(f.logicalId) && !replacedLogical.has(f.logicalId)) {
      if (isNewSchemaProperty(f)) {
        kept.push({
          ...f,
          unrecorded: true,
          newSchemaProperty: true,
          note: f.note ? `${f.note}; ${NEW_SCHEMA_PROPERTY_NOTE}` : NEW_SCHEMA_PROPERTY_NOTE,
        });
        continue;
      }
      kept.push({
        ...f,
        note: f.note ? `${f.note}; appeared since record` : 'appeared since record',
      });
    } else {
      kept.push({ ...f, unrecorded: true });
    }
  }
  const currentPaths = new Set(
    findings
      .filter((f) => f.tier === 'undeclared' || f.tier === 'atDefault' || f.tier === 'generated')
      .map((f) => `${f.logicalId}.${f.path}`)
  );
  const skippedLogical = new Set(
    findings.filter((f) => f.tier === 'skipped').map((f) => f.logicalId)
  );
  const deletedLogical = new Set(
    findings.filter((f) => f.tier === 'deleted').map((f) => f.logicalId)
  );
  const presentAddedLogical = new Set(
    findings.filter((f) => f.tier === 'added').map((f) => f.logicalId)
  );
  // Require positive proof the parent was read: a skipped or absent parent means the child is
  // unread, not deleted.
  const readParentLogical = new Set(
    findings.filter((f) => f.tier !== 'skipped' && f.tier !== 'deleted').map((f) => f.logicalId)
  );
  const declaredDriftByLogical = new Map<string, string[]>();
  for (const f of findings) {
    if (f.tier !== 'declared') continue;
    const arr = declaredDriftByLogical.get(f.logicalId) ?? [];
    arr.push(f.path);
    declaredDriftByLogical.set(f.logicalId, arr);
  }
  const underDeclaredDrift = (logicalId: string, path: string): boolean =>
    (declaredDriftByLogical.get(logicalId) ?? []).some(
      (p) => path === p || path.startsWith(`${p}.`) || path.startsWith(`${p}[`)
    );
  const promotedStale: string[] = [];
  const removedFromTemplate: string[] = [];
  const replacedStale: string[] = [];
  const typeMismatchStale: string[] = [];
  const adoptedStale: string[] = [];
  const nameStrippedStale: string[] = [];
  const sourceRedeployedStale: string[] = [];
  const sourceUnverified: string[] = [];
  for (const a of recorded) {
    // An added-resource deletion uses the `deleted` tier so it counts as drift but never gets a
    // restore op.
    if (a.path === '') {
      if (presentAddedLogical.has(a.logicalId)) continue;
      const parent = addedChildParentLogicalId(a.logicalId);
      const parentRead = parent !== undefined && readParentLogical.has(parent);
      if (!parentRead) continue;
      if (addedChildWasAdopted(a.logicalId, opts.physicalIdByLogical)) {
        adoptedStale.push(a.logicalId);
        continue;
      }
      kept.push({
        tier: 'deleted',
        logicalId: a.logicalId,
        resourceType: a.resourceType,
        ...(opts.constructPathByLogical?.get(a.logicalId) !== undefined && {
          constructPath: opts.constructPathByLogical.get(a.logicalId),
        }),
        path: '',
        note: 'recorded added resource removed since record',
      });
      continue;
    }
    if (isTypeVoid(a)) {
      typeMismatchStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    if (replacedLogical.has(a.logicalId)) {
      replacedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    if (sourceRedeployedVoid.has(recordedKey(a))) {
      if (sourceSwapped.has(recordedKey(a))) continue;
      sourceRedeployedStale.push(`${a.logicalId}.${a.path}`);
      if (
        !sourceVerified.has(recordedKey(a)) &&
        DEPLOYED_SOURCE_VERIFIABLE[a.resourceType] === a.path
      )
        sourceUnverified.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    if (currentPaths.has(`${a.logicalId}.${a.path}`)) continue;
    if (skippedLogical.has(a.logicalId)) continue;
    if (deletedLogical.has(a.logicalId)) continue;
    if (underDeclaredDrift(a.logicalId, a.path)) continue;
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(a.logicalId)) {
      removedFromTemplate.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(a.logicalId), a.path)) {
      promotedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    if (recordedPathIsNameStripped(a.path)) {
      nameStrippedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    kept.push({
      tier: 'undeclared',
      logicalId: a.logicalId,
      resourceType: a.resourceType,
      ...(opts.constructPathByLogical?.get(a.logicalId) !== undefined && {
        constructPath: opts.constructPathByLogical.get(a.logicalId),
      }),
      ...(opts.physicalIdByLogical?.get(a.logicalId) !== undefined && {
        physicalId: opts.physicalIdByLogical.get(a.logicalId),
      }),
      path: a.path,
      desired: a.value,
      actual: undefined,
      note: 'baseline value removed since record',
    });
  }
  const readGapLogical = new Set(
    findings.filter((f) => f.tier === 'readGap').map((f) => f.logicalId)
  );
  for (const o of baseline.observedDefaults ?? []) {
    if (currentPaths.has(`${o.logicalId}.${o.path}`)) continue;
    if (entryByKey.has(entryKey(o.logicalId, o.resourceType, o.path))) continue;
    if (skippedLogical.has(o.logicalId)) continue;
    if (deletedLogical.has(o.logicalId)) continue;
    if (!readParentLogical.has(o.logicalId)) continue;
    if (readGapLogical.has(o.logicalId)) continue;
    if (isTypeVoid(o)) continue;
    if (replacedLogical.has(o.logicalId)) continue;
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(o.logicalId)) continue;
    if (underDeclaredDrift(o.logicalId, o.path)) continue;
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(o.logicalId), o.path)) continue;
    kept.push({
      tier: 'undeclared',
      logicalId: o.logicalId,
      resourceType: o.resourceType,
      ...(opts.constructPathByLogical?.get(o.logicalId) !== undefined && {
        constructPath: opts.constructPathByLogical.get(o.logicalId),
      }),
      ...(opts.physicalIdByLogical?.get(o.logicalId) !== undefined && {
        physicalId: opts.physicalIdByLogical.get(o.logicalId),
      }),
      path: o.path,
      desired: KNOWN_DEFAULTS[o.resourceType]?.[o.path],
      actual: undefined,
      note: 'observed default deleted since record (the whole value vanished from the live read)',
    });
  }
  if (promotedStale.length > 0) opts.warn?.(formatPromotedStaleNote(promotedStale));
  if (removedFromTemplate.length > 0)
    opts.warn?.(formatRemovedFromTemplateNote(removedFromTemplate));
  if (replacedStale.length > 0) opts.warn?.(formatReplacedStaleNote(replacedStale));
  if (typeMismatchStale.length > 0) opts.warn?.(formatTypeMismatchStaleNote(typeMismatchStale));
  if (adoptedStale.length > 0) opts.warn?.(formatAdoptedStaleNote(adoptedStale));
  if (nameStrippedStale.length > 0) opts.warn?.(formatNameStrippedStaleNote(nameStrippedStale));
  if (sourceRedeployedStale.length > 0)
    opts.warn?.(formatSourceRedeployedStaleNote(sourceRedeployedStale));
  if (sourceUnverified.length > 0) opts.warn?.(formatSourceUnverifiedNote(sourceUnverified));
  return kept;
}

export function formatSourceRedeployedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject =
    n === 1
      ? `baseline entry (${paths[0]}) is a content hash whose`
      : `${n} baseline entries are content hashes whose`;
  return `note: ${subject} declared code was redeployed via CloudFormation since record — re-run \`cdkrd record\` to watch the new code.`;
}

export function formatSourceUnverifiedNote(paths: string[]): string {
  return `note: could not verify ${paths.join(', ')} against the content the template deploys (the deployed asset could not be read or matched to a local synthesized asset, or the live hash was not read) — an out-of-band change since that deploy is not detected until \`cdkrd record\` re-runs.`;
}

export function formatPromotedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) is` : `${n} baseline entries are`;
  const them = n === 1 ? 'it' : 'them';
  return `note: ${subject} now declared in the template — re-run \`cdkrd record\` to clean ${them} up.`;
}

export function formatRemovedFromTemplateNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) belongs` : `${n} baseline entries belong`;
  return `note: ${subject} to resources no longer in the template — re-run \`cdkrd record\` to clean them up.`;
}

export function formatReplacedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) was` : `${n} baseline entries were`;
  return `note: ${subject} recorded against a resource since REPLACED by a deploy — re-run \`cdkrd record\`.`;
}

export function formatTypeMismatchStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) was` : `${n} baseline entries were`;
  return `note: ${subject} recorded against a resource whose logicalId now has a DIFFERENT type — re-run \`cdkrd record\`.`;
}

export function formatAdoptedStaleNote(logicalIds: string[]): string {
  const n = logicalIds.length;
  const subject =
    n === 1
      ? `recorded added resource (${logicalIds[0]}) was`
      : `${n} recorded added resources were`;
  return `note: ${subject} adopted into the template (now IaC-managed) — re-run \`cdkrd record\` to clean up the baseline.`;
}

export function formatNameStrippedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) is` : `${n} baseline entries are`;
  return `note: ${subject} an AWS-managed field cdkrd now strips (recorded by an older version) — re-run \`cdkrd record\` to clean it up.`;
}

export function declaredKeysByLogical(
  resources: { logicalId: string; declared: Record<string, unknown> }[]
): Map<string, Record<string, unknown>> {
  return new Map(resources.map((r) => [r.logicalId, r.declared]));
}

export function constructPathsByLogical(
  resources: { logicalId: string; constructPath?: string | undefined }[]
): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of resources) if (r.constructPath !== undefined) m.set(r.logicalId, r.constructPath);
  return m;
}

export function physicalIdsByLogical(
  resources: { logicalId: string; physicalId?: string | undefined }[]
): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of resources) if (r.physicalId !== undefined) m.set(r.logicalId, r.physicalId);
  return m;
}

export function warnBaselineSchemaV1(
  baseline: BaselineFile,
  stackName: string,
  warn: (s: string) => void = console.error
): void {
  if (baseline.completeResources === undefined) {
    warn(
      `note: ${stackName}: baseline predates snapshot tracking — new out-of-band values read as unrecorded, not drift; re-run \`cdkrd record\` to upgrade it.`
    );
  }
}

export function warnTemplateHashDrift(
  baseline: BaselineFile,
  rawTemplate: string,
  stackName: string,
  warn: (s: string) => void = console.error
): void {
  if (!baseline.templateHash) return;
  if (baseline.templateHash !== hashTemplate(rawTemplate)) {
    warn(
      `note: ${stackName}: baseline was captured against a different template version — consider re-running \`cdkrd record\`.`
    );
  }
}
