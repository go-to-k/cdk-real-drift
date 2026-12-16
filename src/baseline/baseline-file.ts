// Git-committed baseline file: .cdkrd/baselines/<stack>.<accountId>.<region>.json
// Stores the RECORDED undeclared property values (the only thing with no other
// source of truth — declared desired comes live from GetTemplate).
//
// Lives under the `baselines/` subdirectory (not flat in `.cdkrd/`) so the machine-
// generated baselines stay visually separated from the hand-edited `.cdkrd/ignore.yaml`
// policy file — the directory name labels the role, and a multi-env tree of baselines
// stays tidy. JSON, not YAML (unlike ignore.yaml): a baseline is wholesale-rewritten
// machine data with no comment expectation, so deterministic JSON is the right fit.
//
// Undeclared classification is PER ENTRY, not per file (R62): an undeclared
// finding with a matching entry is suppressed; with an entry whose value differs
// it is drift; with NO entry it is drift only if its resource is listed in
// `completeResources` (the record snapshot covered that whole resource, so the
// value APPEARED since) — otherwise the user never decided on it and it is
// UNRECORDED, not drift. File existence alone decides nothing: a cherry-pick
// record of one value must not flip the other hundred from unrecorded to drift.
//
// The accountId is in the FILENAME (not just a field) so the same stack name
// deployed to multiple accounts (the common `env: { account: PERSONAL || SHARED }`
// CDK pattern) gets one baseline file PER account — they never collide, and a
// personal-account run is not blocked by the shared-account baseline. The accountId
// is only known after a gather (DescribeStackResources), so `loadBaseline` must be
// called after the desired model is resolved.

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

// #1637: a top-level path OBSERVED at its AWS default at record time — a RecordedEntry
// minus the value (the value IS the KNOWN_DEFAULTS pin, so storing it would only drift
// from the table). Only paths in OBSERVED_DEFAULT_TRACKED_PATHS are captured.
export interface ObservedDefaultEntry {
  logicalId: string;
  resourceType: string;
  path: string;
}

// #1637: the CURATED (type -> top-level paths) set whose atDefault observation is
// persisted into the baseline so a later out-of-band DELETION of the whole value (the
// property VANISHES from the Cloud Control read — e.g. `aws s3api
// delete-public-access-block`) surfaces as drift. Every other detection mechanism keys
// on a live VALUE being present (the KNOWN_DEFAULTS equality gate, MEANINGFUL_WHEN_OFF
// #1635, "appeared since record"), so a vanished unrecorded default is otherwise
// invisible. Curated, NOT blanket: Cloud Control read shapes fluctuate across handler
// versions (properties appear/disappear with no user action — the second-deploy-echo
// hunts proved this), so tracking every atDefault path would false-flag handler churn
// as "vanished". Add a path only when (a) its presence is stable on a clean resource
// and (b) its deletion is a meaningful out-of-band act. Each entry's restore value for
// revert is its KNOWN_DEFAULTS pin.
export const OBSERVED_DEFAULT_TRACKED_PATHS: Record<string, readonly string[]> = {
  // Live-proven (#1637, hunt 2026-07-14): `delete-public-access-block` removes the
  // whole property from the CC read, silently opening the bucket to public
  // ACLs/policies. A fresh bucket ALWAYS reads the all-true default (the KNOWN_DEFAULTS
  // pin, S3's new-bucket default since 2023-04), so the observation is stable; a LEGACY
  // bucket that never had a PAB config reads ABSENT at record time too — nothing is
  // observed, so it can never false-flag.
  'AWS::S3::Bucket': ['PublicAccessBlockConfiguration'],
};

export interface BaselineFile {
  schemaVersion: 1 | 2; // v1 files load fine; completeResources is absent (= nothing complete)
  stackName: string;
  region: string;
  accountId: string; // the AWS account the baseline was captured in (per-account guard)
  capturedAt: string;
  templateHash: string;
  recorded: RecordedEntry[];
  // v2 (R62): logicalIds whose undeclared snapshot was COMPLETE at record time —
  // every undeclared value the resource then had is in `recorded` (a resource with
  // zero undeclared values is trivially complete). An entry-less undeclared value
  // on a complete resource APPEARED since record = drift; on any other resource it
  // is UNRECORDED (never decided). Monotonic: once complete, a resource stays
  // complete (declining to record a new appeared value must not demote it back).
  completeResources?: string[];
  // #674: logicalId -> the PHYSICAL id the recorded entries were snapshot against.
  // Additive & OPTIONAL — old committed baselines have none, and a resource whose
  // physical id was unknown at record time is simply absent. At `applyBaseline` time
  // an entry's recorded physical id (if present) is compared to the LIVE physical id:
  // when they DIFFER, the resource was REPLACED by a deploy (create-before-delete,
  // new physical id, fresh AWS defaults), so its recorded entries belong to the old,
  // deleted resource and must NOT surface as drift against the new one. Absent/unknown
  // recorded id -> fall back to today's behavior (never void).
  recordedPhysicalIds?: Record<string, string>;
  // Stale-source void (the property-level sibling of #674's replacement void): recordedKey
  // (`<logicalId>::<path>`) -> a fingerprint of the entry's DECLARED SOURCE value at record
  // time. Only stamped for RECORDABLE_GENERATED content-hash entries (Lambda::Function
  // CodeSha256 -> declared `Code`, Glue::Job ScriptSha256 -> declared
  // `Command.ScriptLocation`). At `applyBaseline` time a stored fingerprint that DIFFERS
  // from the current declared source proves the source was redeployed THROUGH CloudFormation
  // since record (a legit IaC code update, not an out-of-band swap) — the recorded hash is
  // stale, so it is VOID (folded + a re-record nudge), never surfaced as false "changed
  // since record" drift. An out-of-band swap never touches the template, so its fingerprint
  // matches and detection is fully preserved. Additive & OPTIONAL: old committed baselines
  // have none and keep today's behavior until the next `record` stamps it.
  recordedSourceFingerprints?: Record<string, string>;
  // #1637: top-level paths observed AT their AWS default at record time (curated —
  // OBSERVED_DEFAULT_TRACKED_PATHS only). An observed path with NO current
  // undeclared-side finding on a positively-READ resource means the whole value was
  // DELETED out of band (it vanished from the live read) — surfaced as drift with the
  // KNOWN_DEFAULTS pin as the restore value. Additive & OPTIONAL: old committed
  // baselines have none and keep today's behavior until the next `record` stamps it.
  observedDefaults?: ObservedDefaultEntry[];
  // #1737: declared PARENTS whose child-enumerator scan completed at record time AND
  // whose then-present out-of-band children were all endorsed into `recorded` — the
  // child inventory was recorded COMPLETE. An `added` finding with NO recorded entry
  // under such a parent provably APPEARED after the record, so applyBaseline keeps it
  // as CONFIRMED "created out of band" drift (it fails `check --fail`) instead of
  // potential-only inventory. Additive & OPTIONAL: old committed baselines have none,
  // and a marker is only stamped by a binary whose enumerator actually scanned the
  // parent — so a cdkrd upgrade that ADDS an enumerator can never false-confirm
  // pre-existing children (#764's endorsement contract stays honored). NOT monotonic
  // by design: a re-record whose scan failed (or where the user declined to endorse a
  // present child) drops the marker, falling back to the safe potential-only behavior.
  enumeratedParents?: EnumeratedParentEntry[];
  // #2004: resourceType -> the TOP-LEVEL property names of the CloudFormation registry
  // schema the record ran against (sorted). AWS adds properties to a type's schema over
  // time (region by region), and Cloud Control then starts returning them with their
  // server-side value — a value that was always in effect and only became READABLE. A
  // live-only value with no entry on a complete resource whose top-level property is NOT
  // in this list but IS in the current schema is therefore inventory ("new schema property
  // since record"), not confirmed "appeared since record" drift. Only a schema actually
  // fetched is stamped (never the EMPTY DescribeType-failure fallback); a type not fetched
  // this run keeps its previous stamp. Additive & OPTIONAL: an old baseline without it, or
  // a type absent from it, keeps today's behavior.
  schemaProperties?: Record<string, string[]>;
  // #2004: logicalId -> names (whole property) or value paths in its type's
  // `schemaProperties` stamp whose value on THIS resource was not captured when the stamp
  // advanced (the user declined / ignored it, or the
  // resource or that property went unread). The stamp is per TYPE, so this per-RESOURCE
  // exception keeps such a value "new schema property" inventory on that resource only,
  // while a correctly-read sibling of the same type is watched as usual. Cleared when a
  // record captures the value (or reads the resource with the property unset). Optional.
  schemaPropertiesPending?: Record<string, string[]>;
  // #2004: resourceType -> the NESTED property paths of the registry schema the record ran
  // against (depth >= 2, dotted, `*` for an array item, `<path>.**` boundary markers;
  // SchemaInfo.propertyPaths). The
  // nested twin of `schemaProperties`: a live-only value with no entry on a complete resource
  // whose ancestor-or-self schema path is NOT in this list but IS in the current schema is a
  // sub-property AWS added under an existing property — inventory, not drift. Same union /
  // carry-over / prune rules as `schemaProperties`. Optional: a type absent from it (a
  // baseline written before nested stamps, or a schema above MAX_STAMPED_NESTED_PATHS)
  // keeps today's nested drift. Pending values under a new nested path ride
  // `schemaPropertiesPending` (a `*` segment there matches any array element).
  schemaPropertyPaths?: Record<string, string[]>;
}

// #1737: one `enumeratedParents` marker — the parent's template identity (the same
// logicalId+resourceType pair the `added` finding carries as parentLogicalId /
// parentResourceType).
export interface EnumeratedParentEntry {
  logicalId: string;
  resourceType: string;
}

// #1048: the known top-level keys of a baseline file (the `BaselineFile` fields). Used to
// reject an unknown/typo'd top-level key at load. `accepted` is the legacy alias migrated to
// `recorded` (and deleted) BEFORE this check runs, so it is intentionally NOT listed here.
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
// #1048: the known keys of a `recorded` array element. A typo'd key (`Value`, `vaule`) whose
// intended `value` is then ABSENT reads as recorded `undefined` — a confirmed-drift false
// positive that survives `check`. So per entry, unknown keys are rejected AND `value` must be
// PRESENT (an intentional recorded `null` is expressible as `null`).
const KNOWN_RECORDED_ENTRY_KEYS = new Set<string>(['logicalId', 'resourceType', 'path', 'value']);

// #1077: Windows reserved DOS device names. On the Win32 namespace, ANY final path
// component whose BASE NAME (the part before the FIRST dot, case-insensitively) equals
// one of these resolves to a DEVICE, not a file — `nul.111.us-east-1.json` IS `\\.\NUL`.
// So `record Nul` writes the baseline JSON into the NUL device (silent data loss with a
// success exit code), `con.*` blocks/hangs, and a committed `con.<acct>.<region>.json`
// breaks Windows teammates' `git clone`/checkout (git-for-Windows refuses reserved
// names, bricking the whole clone). All of these ARE valid CloudFormation stack names.
// The accountId (digits) and region are safe; only the stack-name component can collide.
const RESERVED_DOS_DEVICE_NAMES = new Set<string>([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`), // COM1..COM9
  ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`), // LPT1..LPT9
]);

// #1077: sanitize the stack-name component so it can never resolve to a Windows DOS
// device. Only names whose base name (before the first dot, case-insensitively) IS a
// reserved device are transformed — we append a single `_` right after the base name
// (`nul` -> `nul_`, `con.foo` -> `con_.foo`, `NUL` -> `NUL_`). Every other stack name is
// returned UNCHANGED (no migration for the 99.9% case).
//
// INJECTIVITY: a valid CloudFormation stack name is `[A-Za-z][-A-Za-z0-9]*` — letters,
// digits, and hyphens ONLY, never an underscore. The transform inserts an `_`, so a
// transformed reserved name (`nul_`, `con_`, `com1_`, …) can NEVER equal any real
// (untransformed, `_`-free) stack name. Two distinct stack names therefore never map to
// the same on-disk filename: reserved names get a `_`-bearing base name that no plain
// name can produce, and every plain name maps to itself. The mapping is also stable and
// deterministic (same input -> same output) and reversible enough that every caller of
// `baselinePath` (read in loadBaseline, write in writeBaselineFile) computes the SAME path.
export function sanitizeStackNameComponent(stackName: string): string {
  const firstDot = stackName.indexOf('.');
  const base = firstDot === -1 ? stackName : stackName.slice(0, firstDot);
  const rest = firstDot === -1 ? '' : stackName.slice(firstDot); // includes the leading '.'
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
    // Surface JSON.parse's own diagnostic (it names the offending token + position, e.g.
    // `Unexpected token '<', "<<<<<<< HEAD"... is not valid JSON`) — the bare message dropped
    // it, leaving the user no location. An unresolved git merge-conflict marker is the #1 way
    // this committed file breaks; recognize it and point at the recovery (#1137, the deferred
    // JSON half of #1049 — mirrors the ignore.yaml diagnostic in config-file.ts).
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
  // Identity guard (load side): the baseline is keyed on three axes —
  // stackName.accountId.region — encoded in BOTH the filename and the stored fields.
  // The account axis is checked by the secondary `checkBaselineAccount` guard the
  // callers invoke; this checks the OTHER two, so a file whose stored `stackName`/
  // `region` disagrees with the path it was loaded from (hand-copied / renamed to the
  // wrong path, or a case-insensitive-FS collision like `MyStack` vs `mystack` sharing
  // one on-disk file) fails LOUDLY here (caller surfaces exit 2) instead of silently
  // applying another env's recorded state. Only checked when the field is PRESENT — an
  // older/partial file with no `stackName`/`region` is tolerated (the next `record`
  // stamps it), mirroring `checkBaselineAccount`'s leniency for a missing accountId.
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
  // Back-compat: baselines written before `accept` was renamed to `record` stored the
  // entries under `accepted`; the field is now `recorded`. Read the old key so a
  // committed baseline keeps loading — the next `record` rewrites it under `recorded`.
  if (parsed.recorded === undefined && parsed.accepted !== undefined)
    parsed.recorded = parsed.accepted;
  delete parsed.accepted;
  // Fail-safe validation (a baseline is a git-committed, hand-editable, cross-version
  // artifact): a newer schemaVersion must error CLEARLY rather than be silently
  // mis-applied as v2, and a missing/non-array `recorded` must error here rather than
  // crash later with an opaque TypeError inside applyBaseline (`recorded.find`).
  // A PRESENT schemaVersion must be a number: reject a non-number (e.g. a string "3"
  // from a bad merge or hand-edit) rather than let it slip past the `> 2` future-guard
  // below (which only fires for numbers) and be silently mis-applied as ≤v2. An ABSENT
  // schemaVersion is tolerated (a very old file with no field reads as v1).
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
  // #1048: reject UNKNOWN top-level keys, naming the offender — a baseline is a git-committed,
  // hand-editable artifact, and a typo'd optional key (`completeResource`, `recordedPhysicalId`)
  // otherwise slips through SILENTLY and turns a whole detection mechanism off (R62 completeness,
  // #674 replacement voiding). Mirrors config-file.ts's top-level unknown-key rejection. Only
  // PRESENT strangers are rejected — ABSENT optional keys (old files) still load fine, and a
  // future schemaVersion's new keys are refused earlier by the `> 2` guard above.
  const unknownTop = Object.keys(parsed).filter((k) => !KNOWN_BASELINE_KEYS.has(k));
  if (unknownTop.length > 0)
    throw new Error(
      `baseline file ${path}: unknown key(s) ${unknownTop.map((k) => `"${k}"`).join(', ')} — known keys: ${[...KNOWN_BASELINE_KEYS].map((k) => `"${k}"`).join(', ')} (a typo silently disables detection; correct or remove it)`
    );
  // Element-level validation (#794): the container shape passing is not enough — a
  // baseline is git-committed, hand-editable, and merge-conflictable, so a malformed
  // ELEMENT (a `null` entry from a bad merge, a scalar where an array/map is expected)
  // must fail LOUDLY here (naming the file + the offending index/key) rather than crash
  // opaquely deep in applyBaseline (`recorded.find` on a null → "Cannot read properties
  // of null") or silently misbehave (`new Set("MyRes")` iterating string CHARACTERS,
  // turning completeness quietly off). Same loud-vs-silent principle the ignore.yaml
  // validation applies (config-file.ts validateIgnoreEntry).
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

/**
 * #794: validate one `recorded` array element. Each must be a non-null object with a
 * string `logicalId` and a string `path` (the two fields the match logic reads —
 * `recorded.find(a => a.logicalId === … && a.path === …)`), plus a string `resourceType`
 * (used for the #793 type-mismatch guard and stamped onto the synthetic removed-since-record
 * finding). `value` is intentionally unconstrained (any JSON is a valid recorded value,
 * including `null`). Errors name the file + the offending index/key, mirroring the
 * ignore.yaml validation style.
 */
function validateRecordedEntry(entry: unknown, index: number, path: string): void {
  const at = `baseline file ${path}: \`recorded\`[${index}]`;
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
    throw new Error(`${at} must be an object { logicalId, resourceType, path, value }`);
  const obj = entry as Record<string, unknown>;
  for (const k of ['logicalId', 'resourceType', 'path'] as const)
    if (typeof obj[k] !== 'string')
      throw new Error(`${at}: "${k}" is required and must be a string`);
  // #1048: reject an unknown/typo'd per-entry key (`Value`, `vaule`) — otherwise the intended
  // `value` is ABSENT, reads as recorded `undefined`, and false-surfaces the live value as
  // confirmed drift (invisible: the typo'd key shows nowhere). Mirrors config-file.ts's
  // per-rule unknown-key rejection.
  const unknown = Object.keys(obj).filter((k) => !KNOWN_RECORDED_ENTRY_KEYS.has(k));
  if (unknown.length > 0)
    throw new Error(
      `${at}: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: "logicalId", "resourceType", "path", "value" (a typo'd "value" false-flags confirmed drift)`
    );
  // `value` must be PRESENT: absence is indistinguishable from a typo and means recorded
  // `undefined` (compares false against everything). An intentional recorded value of nothing
  // is written as `null`.
  if (!('value' in obj))
    throw new Error(`${at}: "value" is required (use null for an empty value)`);
}

/**
 * #1047: reject duplicate `recorded` identity keys at load. The baseline is git-committed,
 * hand-editable, and merge-conflictable, so a bad merge / hand-edit can leave TWO entries
 * sharing the SAME identity — `(logicalId, path, resourceType)` — with DIFFERENT values. The
 * #794 shape validation above proves each element is well-FORMED but never cross-checks
 * identity, so such a file loads cleanly and then misbehaves: every match site
 * (`recorded.find(...)` in applyBaseline / splitRecordedByBaseline) silently first-wins — so
 * if LIVE equals the SECOND duplicate the finding is NOT suppressed and false-surfaces as
 * confirmed drift — AND the removed-since-record loop iterates ALL entries, emitting TWO
 * identical "baseline value removed since record" findings for the one path (an inflated
 * drift count). The identity here is exactly the one the match sites compare on (see
 * `entryMatches` / splitRecordedByBaseline's `.find`), so a collision is genuinely
 * ambiguous — the file is corrupt. Fail LOUDLY (naming the duplicated identity) rather than
 * silently pick the first, mirroring #794's loud-vs-silent principle. Entries are all
 * shape-validated by this point, so `logicalId`/`resourceType`/`path` are known strings.
 */
function validateRecordedUniqueness(recorded: RecordedEntry[], path: string): void {
  const seen = new Set<string>();
  recorded.forEach((entry, i) => {
    // key on the SAME three axes the match sites compare (logicalId + path + resourceType);
    // JSON.stringify a tuple to keep the delimiter unambiguous across arbitrary field values.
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

/**
 * #794: validate `completeResources` (optional; absent on v1 files). When present it must
 * be an array of strings — a bare string would have `new Set(...)` iterate its CHARACTERS
 * (silently mis-scoping completeness), and a number would crash with an opaque
 * "not iterable" later. Reject both loudly, naming the file + index.
 */
function validateCompleteResources(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`completeResources\``;
  if (!Array.isArray(value)) throw new Error(`${at} must be an array of strings`);
  value.forEach((v, i) => {
    if (typeof v !== 'string') throw new Error(`${at}[${i}] must be a string`);
  });
}

/**
 * #794: validate `recordedPhysicalIds` (optional; #674). When present it must be a plain
 * object mapping string logicalId -> string physical id — `Object.entries` on a non-object
 * or a non-string value would otherwise mis-drive the #674 replacement check silently.
 * Reject non-object shapes and non-string values loudly, naming the file + key.
 */
function validateRecordedPhysicalIds(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`recordedPhysicalIds\``;
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object mapping logicalId to physical id`);
  for (const [key, v] of Object.entries(value as Record<string, unknown>))
    if (typeof v !== 'string') throw new Error(`${at}: "${key}" must map to a string`);
}

/**
 * Validate `recordedSourceFingerprints` (optional). When present it must be a plain object
 * mapping string recordedKey -> string fingerprint — a non-object or a non-string value would
 * otherwise mis-drive the stale-source void silently (the same loud-vs-silent principle as
 * validateRecordedPhysicalIds). Reject bad shapes loudly, naming the file + key.
 */
function validateRecordedSourceFingerprints(value: unknown, path: string): void {
  if (value === undefined) return;
  const at = `baseline file ${path}: \`recordedSourceFingerprints\``;
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new Error(`${at} must be an object mapping "<logicalId>::<path>" to a fingerprint`);
  for (const [key, v] of Object.entries(value as Record<string, unknown>))
    if (typeof v !== 'string') throw new Error(`${at}: "${key}" must map to a string`);
}

/**
 * #1637: validate `observedDefaults` (optional). When present it must be an array of
 * { logicalId, resourceType, path } string triples with no unknown keys — the same
 * loud-vs-silent principle as validateRecordedEntry (a typo'd key silently disables the
 * vanish detection this field exists to drive). No `value` field by design: the restore
 * value is the KNOWN_DEFAULTS pin.
 */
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

/**
 * #1737: validate `enumeratedParents` (optional). When present it must be an array of
 * { logicalId, resourceType } string pairs with no unknown keys — same loud-vs-silent
 * principle as validateObservedDefaults (a malformed marker would silently disable the
 * appeared-since-record confirmation this field exists to drive).
 */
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

/**
 * #2004: validate `schemaProperties` (optional). When present it must be a plain object
 * mapping resourceType -> array of property-name strings — a bare string would make the
 * membership test match SUBSTRINGS, and a non-array would crash later. Same loud-vs-silent
 * principle as validateCompleteResources.
 */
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

/** Deterministic order for `recorded` entries: lexicographic by (logicalId, path).
 *  The single point where order is imposed — read/compare logic is order-independent,
 *  so this only affects the bytes on disk. Without it the entries inherit findings
 *  order (= template Resources order), so a pure CDK refactor that reorders construct
 *  definitions would produce a whole-file reordering diff on the next `record` even
 *  though no recorded VALUE changed — breaking "the baseline PR diff = a review of the
 *  real state we record". A non-locale comparator keeps it byte-stable across machines. */
function sortRecorded(recorded: RecordedEntry[]): RecordedEntry[] {
  return [...recorded].sort(
    (a, b) =>
      (a.logicalId < b.logicalId ? -1 : a.logicalId > b.logicalId ? 1 : 0) ||
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)
  );
}

/** #674/#792: keep physical ids for logicalIds that either carry a recorded entry OR
 *  are snapshot-`complete` (a complete resource with ZERO undeclared entries has nothing
 *  in `recorded`, but its physical id must still be persisted so #674's replacement void
 *  fires for it — else an out-of-band REPLACEMENT of a zero-entry complete resource, whose
 *  fresh AWS defaults now "appear since record", surfaces as false drift). Sorted keys keep
 *  the JSON byte-stable; a logicalId neither recorded nor complete is dropped as dead. */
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

// Byte-stable + pruned write form of `recordedSourceFingerprints`: sorted keys, kept only
// for recordedKeys still present in `recorded` (mirrors sortedPhysicalIds — a fingerprint
// belongs to its entry, so it is shed with it).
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
  // sort at the write point (not per entry-generation path) so every caller — record,
  // selective record, check's first-run offer — lands the same deterministic order.
  // #2004: an EMPTY stamp is dropped (not spread through), so old-shaped files stay identical.
  const { schemaProperties, schemaPropertiesPending, schemaPropertyPaths, ...rest } = b;
  const stable: BaselineFile = {
    ...rest,
    recorded: sortRecorded(b.recorded),
    ...(b.completeResources ? { completeResources: [...b.completeResources].sort() } : {}),
    // #674/#792: write the physical-id map with sorted keys so the JSON stays byte-stable
    // across machines (same clean-PR-diff goal as sortRecorded). Kept for logicalIds that
    // have a recorded entry OR are snapshot-`complete` — a complete resource with zero
    // undeclared entries must still carry its id so #674's replacement void can fire for
    // it (else an out-of-band REPLACEMENT surfaces as false "appeared since record").
    ...(b.recordedPhysicalIds
      ? {
          recordedPhysicalIds: sortedPhysicalIds(
            b.recordedPhysicalIds,
            b.recorded,
            b.completeResources ?? []
          ),
        }
      : {}),
    // Same byte-stability + pruning for the source-fingerprint map: sorted keys, kept
    // only for entries actually present in `recorded` (a dropped entry sheds its
    // fingerprint with it).
    ...(b.recordedSourceFingerprints
      ? {
          recordedSourceFingerprints: sortedSourceFingerprints(
            b.recordedSourceFingerprints,
            b.recorded
          ),
        }
      : {}),
    // #1637: same byte-stability for the observed-default paths (sorted like `recorded`).
    ...(b.observedDefaults && b.observedDefaults.length > 0
      ? {
          observedDefaults: [...b.observedDefaults].sort(
            (a, c) =>
              (a.logicalId < c.logicalId ? -1 : a.logicalId > c.logicalId ? 1 : 0) ||
              (a.path < c.path ? -1 : a.path > c.path ? 1 : 0)
          ),
        }
      : {}),
    // #1737: same byte-stability for the child-scan-complete parent markers.
    ...(b.enumeratedParents && b.enumeratedParents.length > 0
      ? {
          enumeratedParents: [...b.enumeratedParents].sort(
            (a, c) =>
              (a.logicalId < c.logicalId ? -1 : a.logicalId > c.logicalId ? 1 : 0) ||
              (a.resourceType < c.resourceType ? -1 : a.resourceType > c.resourceType ? 1 : 0)
          ),
        }
      : {}),
    // #2004: sorted type keys and sorted, de-duplicated names, so the stamp is byte-stable.
    ...(schemaProperties && Object.keys(schemaProperties).length > 0
      ? { schemaProperties: sortedSchemaProperties(schemaProperties) }
      : {}),
    ...(schemaPropertiesPending && Object.keys(schemaPropertiesPending).length > 0
      ? { schemaPropertiesPending: sortedSchemaProperties(schemaPropertiesPending) }
      : {}),
    ...(schemaPropertyPaths && Object.keys(schemaPropertyPaths).length > 0
      ? { schemaPropertyPaths: sortedSchemaProperties(schemaPropertyPaths) }
      : {}),
  };
  await writeFile(p, JSON.stringify(stable, null, 2) + '\n', 'utf8'); // pretty + stable for clean PR diffs
  return p;
}

/**
 * Which resources the record snapshot covered COMPLETELY (R62): every undeclared
 * finding of the resource is in `recorded` (zero undeclared findings = trivially
 * complete), and the resource was actually observed — a `skipped` (unread),
 * `deleted`, or `readGap` (part of its live model UNREAD) resource cannot be
 * snapshot. A `readGap` finding means some of the resource's live state could not
 * be read this run (#795), so undeclared values hidden behind that gap were NOT
 * captured — the resource must not claim completeness, else a later cdkrd that
 * closes the read gap would surface those newly-visible values as false "appeared
 * since record" drift.
 *
 * #1078: an `ignored`-tier value whose path is ABSENT from `recorded` also blocks
 * completeness (and — unlike the other blocks — DEMOTES a previously-complete
 * resource, overriding monotonicity). An ignore rule re-tags an undeclared finding
 * `ignored`, so `buildRecorded` drops it and this value never enters the snapshot;
 * marking the resource complete anyway would treat that value as "known-absent". But
 * an ignore rule can be DELETED (the documented un-ignore) — and when it dies the
 * value (unchanged all along) would then read as false CONFIRMED "appeared since
 * record" drift against a complete resource, instead of returning to `unrecorded`
 * `[Potential Drift]`. So an ignored-and-unrecorded path keeps its resource
 * INCOMPLETE, so un-ignoring lands the untouched value back at `unrecorded`. This
 * pairs with `carryForwardIgnored` (WRITE side): a value with a PRIOR recorded entry
 * IS carried into `recorded`, so its path IS present, so it does NOT block here — a
 * previously-endorsed value survives an ignore-era record and stays complete. Only a
 * NEVER-recorded ignored path (no entry to carry) demotes completeness.
 * Monotonic via `previousComplete`: once complete, a resource stays complete
 * (declining to record an appeared-since-record value keeps it drift, instead of
 * demoting it back to unrecorded) — pruned to ids still in the template. The #1078
 * ignored-and-unrecorded demotion is the one deliberate exception (the un-ignore
 * lifecycle must round-trip).
 */
export function computeCompleteResources(
  allLogicalIds: string[],
  findings: Finding[],
  recorded: RecordedEntry[],
  previousComplete: string[] = []
): string[] {
  const recordedKeys = new Set(recorded.map(recordedKey));
  const blocked = new Set<string>();
  // #1078: ids blocked because an ignored value is not in the snapshot — these DEMOTE a
  // previously-complete resource too (they win over `previousComplete` monotonicity), so
  // deleting the ignore rule returns the value to `unrecorded`, never false "appeared".
  const blockedByIgnore = new Set<string>();
  for (const f of findings) {
    // #1582: a WRITE-ONLY readGap (a declared, expectedly-unreadable secret/token/password —
    // e.g. RDS MasterUserPassword) does NOT mean the readable undeclared model was unread, so it
    // must NOT block completeness — otherwise "appeared since record" detection is silently
    // disabled for every resource declaring a write-only prop (a false negative). A GENUINE
    // readGap (Cloud Control could not read a declared prop back) still blocks.
    // #1952: same for a compare-only readGap (the value was read; only its check is unverifiable).
    if (
      f.tier === 'skipped' ||
      f.tier === 'deleted' ||
      (f.tier === 'readGap' && !f.writeOnly && !f.compareOnly)
    )
      blocked.add(f.logicalId);
    if (f.tier === 'undeclared' && !recordedKeys.has(recordedKey(f))) blocked.add(f.logicalId);
    // #1277: only DEMOTE for an ignored value that originated `undeclared`. `record`
    // snapshots undeclared/added values only, so a never-recorded UNDECLARED value
    // legitimately keeps its resource incomplete (the #1078 round-trip). A DECLARED (or
    // `added`) path is NEVER in `recorded`, so without this gate the guard would fire
    // UNCONDITIONALLY on every ignored declared drift — silently marking the resource
    // not-snapshot-complete and downgrading a later out-of-band appearance from confirmed
    // "appeared since record" drift to `unrecorded` (an FN). `applyIgnores` stamps the
    // provenance on `ignoredFrom`.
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

/** Write a baseline for a stack from a check run's findings + raw template.
 *  Shared by `record` and `check`'s first-run interactive offer. Pass `recorded`
 *  to record a pre-filtered subset (selective record); omit it to record ALL
 *  undeclared findings (the default — same as `buildRecorded(findings)`).
 *  `opts.allLogicalIds` (the template's full resource list) feeds the
 *  completeResources computation — without it, resources with no findings at all
 *  (read clean) would be invisible here; `opts.previous` keeps completeness
 *  monotonic across re-records. */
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
    // #674: logicalId -> live physical id at record time, so a later deploy that
    // REPLACES a resource (new physical id) can void its stale recorded entries.
    // Optional: an omitting caller keeps today's (physical-id-less) behavior.
    physicalIdByLogical?: Map<string, string> | undefined;
    // logicalId -> declared model at record time, so a recordable-generated content hash
    // (Lambda CodeSha256, Glue ScriptSha256) can be fingerprinted against its DECLARED
    // source — letting a later legit code deploy void the stale hash instead of
    // false-surfacing it. Optional: an omitting caller keeps today's behavior.
    declaredByLogical?: Map<string, Record<string, unknown>> | undefined;
    // #1737: parents whose child-enumerator scan completed this gather run (Desired's
    // `childScanComplete`). Written as the baseline `enumeratedParents` marker after
    // demoting any parent with a present-but-unendorsed added child (the #790 mirror:
    // declining to record a child must not let it later false-confirm as "appeared").
    // Optional: an omitting caller writes no marker (safe potential-only behavior).
    enumeratedParents?: EnumeratedParentEntry[] | undefined;
    // #2004: resourceType -> top-level property names of the schema fetched this run
    // (Desired's `schemaPropertiesByType`). Written as the baseline `schemaProperties`
    // stamp via buildSchemaProperties. Optional: an omitting caller carries the previous
    // stamp forward unchanged.
    schemaProperties?: Record<string, string[]> | undefined;
    // #2004: the same for the NESTED property paths (Desired's `schemaPropertyPathsByType`),
    // written as the `schemaPropertyPaths` stamp. Optional like `schemaProperties`.
    schemaPropertyPaths?: Record<string, string[]> | undefined;
    // #2004: the template's logicalId -> resourceType, so a previous stamp is pruned only
    // for a type that left the template (never for one whose DescribeType merely failed this
    // run), and a per-resource pending exception finds its type. Optional: an omitting
    // caller prunes nothing.
    templateTypeByLogical?: ReadonlyMap<string, string> | undefined;
    // #2004: logicalIds whose own live model was read this run (Desired's
    // `modelReadLogicalIds`). Optional: omitted, a whole-model miss is inferred from the
    // findings (skipped / deleted / model read failed / a whole-resource readGap).
    modelReadLogicalIds?: string[] | undefined;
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
    // #674/#792: capture the physical id per recorded logicalId AND per zero-entry
    // `complete` resource. writeBaselineFile prunes this to recorded-or-complete ids.
    // Carry forward the previous baseline's map for ids this run did not resolve a
    // physical id for, so a re-record does not drop a previously-captured id (symmetric
    // with carryForwardUnreadable on `recorded`).
    ...buildRecordedPhysicalIds(
      recorded,
      completeResources,
      opts.physicalIdByLogical,
      opts.previous
    ),
    // Declared-source fingerprints for the recordable-generated content-hash entries, so a
    // later legit code deploy voids the stale hash (see recordedSourceFingerprints on the
    // BaselineFile type). Carries the previous fingerprint for entries carried forward
    // unchanged, symmetric with buildRecordedPhysicalIds' prior-id fallback.
    ...buildRecordedSourceFingerprints(recorded, opts.declaredByLogical, opts.previous),
    // #1637: persist the curated paths observed AT their AWS default this run, so a later
    // out-of-band DELETION of the whole value (it vanishes from the live read) surfaces.
    ...buildObservedDefaults(findings, opts.previous),
    // #1737: persist the child-scan-complete parent markers, so a later check can confirm
    // that an added child with no recorded entry APPEARED after this record.
    ...buildEnumeratedParents(opts.enumeratedParents, findings, recorded),
    // #2004: the per-type schema property-name stamp.
    ...buildSchemaProperties(opts.schemaProperties, findings, recorded, opts.previous, {
      typeByLogical: opts.templateTypeByLogical,
      modelRead: opts.modelReadLogicalIds,
      complete: completeResources,
      currentPaths: opts.schemaPropertyPaths,
    }),
  });
  return { path, count: recorded.length };
}

/**
 * #1737: finalize the `enumeratedParents` marker for this record run. Seeds from the
 * gather's scan-complete parents, then DEMOTES any parent that has an `added` finding
 * this run whose entry is NOT in the final recorded set — the user (selective picker /
 * drop flow) or the run itself (a model-read-failed child buildRecorded skips) declined
 * to endorse a PRESENT child, so marking the parent complete would let that child later
 * false-confirm as "appeared since record" (the #790 completeness-demotion mirror).
 * Deterministic sort; `{}` (spread to nothing) when empty so old-shaped baselines stay
 * byte-identical. Pure + exported for unit tests.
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

// #2004: the top-level property a finding path belongs to (`A.B[id].C` -> `A`).
function topLevelProperty(path: string): string {
  return pathSegments(path)[0] ?? path;
}

// #2004: a path split into its steps, keeping an array element / identity step as its raw
// `[<id>]` token (`A.B[x].C` -> ['A', 'B', '[x]', 'C']). A schema path's `*` is a plain step.
function pathTokens(path: string): string[] {
  return [...path.matchAll(/\[[^\]]*\]|[^.[\]]+/g)].map((m) => m[0]);
}

// #2004: tokens back to a path (`[<id>]` appended, a name after a `.`).
function joinTokens(tokens: readonly string[]): string {
  let out = '';
  for (const t of tokens) out += out === '' || t.startsWith('[') ? t : `.${t}`;
  return out;
}

// #2004: a finding path in the registry-schema path grammar: object steps joined by `.`, an
// array element or identity-keyed step (`[0]`, `[Key=x]`) as `*` (`A.B[x].C` -> `A.B.*.C`),
// the same convention as SchemaInfo.propertyPaths / readOnlyPaths.
export function toSchemaPath(path: string): string {
  return pathTokens(path)
    .map((t) => (t.startsWith('[') ? '*' : t))
    .join('.');
}

// #2004: the ancestor-or-self prefixes of a dotted schema path, shortest first (`A.B.C` ->
// `A`, `A.B`, `A.B.C`).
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

// #2004: one pending-entry step against one value step: equal, or the entry's `*` against
// any element step `[<id>]`.
function stepMatches(entryStep: string, valueStep: string): boolean {
  return entryStep === valueStep || (entryStep === '*' && valueStep.startsWith('['));
}

// #2004: the value at `path` is the pending `entry` or under it. An entry is a value path
// (`P[x].A`) or carries `*` steps (`P.*.A`, a nested schema path gained while the model went
// unread), which match any element.
function coversTokens(entry: readonly string[], path: readonly string[]): boolean {
  if (entry.length > path.length) return false;
  for (let i = 0; i < entry.length; i++) if (!stepMatches(entry[i]!, path[i]!)) return false;
  return true;
}
function pendingCovers(entry: string, path: string): boolean {
  return coversTokens(pathTokens(entry), pathTokens(path));
}

// #2004: when the uncaptured value `m` is a STRICT container of `entry` (`P[x]` over `P.*.A`
// or `P[x].A`), the entry narrowed to m's element identity (`P[x].A`); else undefined. A
// pending entry thus never covers a sibling element the record did capture.
function narrowUnder(m: string, entry: string): string | undefined {
  const mt = pathTokens(m);
  const et = pathTokens(entry);
  if (mt.length >= et.length || !coversTokens(et.slice(0, mt.length), mt)) return undefined;
  return joinTokens([...mt, ...et.slice(mt.length)]);
}

// #2004: a `<path>.**` boundary marker in a nested-path list (SCHEMA_PATH_BOUNDARY).
function isBoundary(p: string): boolean {
  return p.endsWith(`.${SCHEMA_PATH_BOUNDARY}`);
}

// #2004: an OWN entry of a plain-object map keyed by a logicalId / resource type. A
// logicalId such as `constructor` or `toString` must not read an inherited prototype member.
function ownEntry<T>(map: Readonly<Record<string, T>> | undefined, key: string): T | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}

/**
 * #2004: build the `schemaProperties` stamp (per TYPE) and its per-RESOURCE
 * `schemaPropertiesPending` exception for this record run.
 *
 * Stamp: for a type whose schema was fetched this run (`current`), the previous stamp UNION
 * the current names — a name never leaves the stamp while the type stays in the template, so
 * a property that briefly drops out of a schema and comes back is not "new" again. With no
 * previous stamp for the type (an old baseline, or a type new to the stack) the current list
 * is stamped as is. A type NOT fetched this run (DescribeType failed) keeps its previous
 * stamp, so a transient failure never drops it.
 *
 * Pending: when a type's stamp gains a name, every resource of that type in the `complete`
 * set being written records what this run did NOT capture there: the whole NAME only when
 * the resource's OWN live model went unread (`opts.modelRead`; a child-scan gap on a read
 * parent does not count), else exactly the uncaptured PATHS under it — a readGap's own path
 * (never an ancestor) and each declined / ignored value. Without this, the untouched value
 * would read as confirmed "appeared since record" drift on the next check. It is per RESOURCE
 * and per PATH, so a correctly-read sibling resource, a recorded child (compared against its
 * entry), a correctly-read sibling path and a child that appears later are all watched.
 * A previously pending entry NEVER widens: it is kept as is while its property is absent from
 * the current schema, the model went unread, or its own value (or a container of it) went
 * uncaptured; otherwise it shrinks to the narrower uncaptured paths under it, so a record
 * that captures the value (or reads it unset) clears it. Only complete resources carry
 * pending entries: on any other one an entry-less value is unrecorded regardless.
 *
 * `opts.typeByLogical` is the template's logicalId -> type (prunes stamps of types and pending
 * entries of resources that left the template; omitted, nothing is pruned and a resource's
 * type comes from its findings). `opts.complete` is the completeResources list being
 * written (omitted, every resource with a finding counts). Each field is omitted when empty,
 * so old-shaped files stay byte-identical. Pure + exported for unit tests.
 */
export function buildSchemaProperties(
  current: Record<string, string[]> | undefined,
  findings: Finding[],
  recorded: RecordedEntry[],
  previous: BaselineFile | undefined,
  opts: {
    typeByLogical?: ReadonlyMap<string, string> | undefined;
    complete?: Iterable<string> | undefined;
    modelRead?: Iterable<string> | undefined;
    // the NESTED property paths fetched this run (Desired's `schemaPropertyPathsByType`)
    currentPaths?: Record<string, string[]> | undefined;
  } = {}
): {
  schemaProperties?: Record<string, string[]>;
  schemaPropertiesPending?: Record<string, string[]>;
  schemaPropertyPaths?: Record<string, string[]>;
} {
  const prev = previous?.schemaProperties ?? {};
  const prevPaths = previous?.schemaPropertyPaths ?? {};
  const prevPending = previous?.schemaPropertiesPending ?? {};
  const typeByLogical = new Map<string, string>(opts.typeByLogical ?? []);
  if (opts.typeByLogical === undefined)
    for (const f of findings)
      if (!typeByLogical.has(f.logicalId)) typeByLogical.set(f.logicalId, f.resourceType);
  const templateTypes =
    opts.typeByLogical === undefined ? undefined : new Set(opts.typeByLogical.values());
  const inTemplate = (type: string): boolean =>
    templateTypes === undefined || templateTypes.has(type);
  const stamp: Record<string, string[]> = {};
  for (const [type, names] of Object.entries(prev))
    if (!ownEntry(current, type) && inTemplate(type)) stamp[type] = [...names];
  for (const [type, names] of Object.entries(current ?? {}))
    stamp[type] = [...new Set([...(ownEntry(prev, type) ?? []), ...names])].sort();
  // The nested stamp: the same union / carry-over / prune, per type.
  const pathStamp: Record<string, string[]> = {};
  for (const [type, paths] of Object.entries(prevPaths))
    if (!ownEntry(opts.currentPaths, type) && inTemplate(type)) pathStamp[type] = [...paths];
  for (const [type, paths] of Object.entries(opts.currentPaths ?? {}))
    pathStamp[type] = [...new Set([...(ownEntry(prevPaths, type) ?? []), ...paths])].sort();

  // Per logicalId: `whole` = its own live model was not read at all; `gaps` = exact paths
  // of a readGap (unread at that path only, never its ancestors); `uncaptured` = exact paths
  // of live values not in `recorded` (declined / ignored).
  const recordedKeys = new Set(recorded.map(recordedKey));
  const modelRead = opts.modelRead === undefined ? undefined : new Set(opts.modelRead);
  const whole = new Set<string>();
  const gaps = new Map<string, Set<string>>();
  const uncaptured = new Map<string, Set<string>>();
  const freeFormMissed = new Set<string>(); // `${logicalId}\0${path}` of uncaptured freeFormKey values
  const add = (m: Map<string, Set<string>>, logicalId: string, v: string): void => {
    const set = m.get(logicalId) ?? new Set<string>();
    set.add(v);
    m.set(logicalId, set);
  };
  for (const f of findings) {
    if (f.tier === 'readGap' && f.path === '') whole.add(f.logicalId);
    else if (f.tier === 'readGap' && !f.writeOnly && !f.compareOnly) add(gaps, f.logicalId, f.path);
    // Without the read set, infer a whole-model miss from the findings. A skipped finding
    // can also be a child-scan gap on a read parent, which only the read set tells apart.
    if (
      modelRead === undefined &&
      (f.tier === 'skipped' || f.tier === 'deleted' || f.modelReadFailed === true)
    )
      whole.add(f.logicalId);
    const undeclaredSide =
      f.tier === 'undeclared' || (f.tier === 'ignored' && f.ignoredFrom === 'undeclared');
    if (undeclaredSide && !recordedKeys.has(recordedKey(f))) {
      add(uncaptured, f.logicalId, f.path);
      if (f.freeFormKey === true) freeFormMissed.add(`${f.logicalId}\0${f.path}`);
    }
  }
  // Per TYPE, built once: the current names, the previous stamp, the names it gains, and
  // the nested paths it gains (boundary markers excluded) plus the nested paths that LEFT the
  // current schema (in the union stamp, absent now).
  type TypeView = {
    inCurrent: Set<string>;
    gainedNames: Set<string>;
    gainedPaths: Set<string>;
    leftPaths: Set<string>;
    // false when this run has no nested paths for the type (above MAX_STAMPED_NESTED_PATHS):
    // nested knowledge is unknown, so pending entries are kept as for an unfetched schema
    pathsKnown: boolean;
  };
  const views = new Map<string, TypeView | undefined>();
  const viewFor = (type: string): TypeView | undefined => {
    if (views.has(type)) return views.get(type);
    const cur = ownEntry(current, type);
    const prevStamp = ownEntry(prev, type);
    let view: TypeView | undefined;
    if (cur && prevStamp) {
      const known = new Set(prevStamp);
      const curPaths = ownEntry(opts.currentPaths, type);
      const prevPathStamp = ownEntry(prevPaths, type);
      const gainedPaths = new Set<string>();
      const leftPaths = new Set<string>();
      // A type without a previous nested stamp (a baseline from before nested stamps) gains
      // nothing: its nested values were drift.
      if (curPaths && prevPathStamp) {
        const curSet = new Set(curPaths);
        const knownPaths = new Set(prevPathStamp);
        // Nothing at or below a boundary (a free-form map / unexpanded recursion) in EITHER
        // schema is ever gained, so no pending entry is created there (detection stops there).
        const boundaries = new Set<string>();
        for (const p of [...curPaths, ...prevPathStamp])
          if (isBoundary(p)) boundaries.add(p.slice(0, -(SCHEMA_PATH_BOUNDARY.length + 1)));
        const belowBoundary = (p: string): boolean =>
          schemaPathPrefixes(p).some((q) => q !== p && boundaries.has(q));
        for (const p of curPaths)
          if (
            !knownPaths.has(p) &&
            !isBoundary(p) &&
            known.has(topLevelProperty(p)) &&
            !belowBoundary(p)
          )
            gainedPaths.add(p);
        for (const p of prevPathStamp)
          if (!curSet.has(p) && !isBoundary(p) && !belowBoundary(p)) leftPaths.add(p);
      }
      view = {
        inCurrent: new Set(cur),
        gainedNames: new Set(cur.filter((name) => !known.has(name))),
        gainedPaths,
        leftPaths,
        pathsKnown: curPaths !== undefined || prevPathStamp === undefined,
      };
    }
    views.set(type, view);
    return view;
  };
  const pending: Record<string, string[]> = {};
  const complete = opts.complete === undefined ? [...typeByLogical.keys()] : [...opts.complete];
  for (const logicalId of complete) {
    const type = typeByLogical.get(logicalId);
    if (type === undefined) continue;
    const before = ownEntry(prevPending, logicalId) ?? [];
    if (!ownEntry(current, type)) {
      // schema not fetched this run: nothing was re-decided, keep what was pending
      if (before.length > 0 && inTemplate(type)) pending[logicalId] = [...before];
      continue;
    }
    const view = viewFor(type);
    if (view === undefined) continue; // first stamp for the type: today's semantics
    const unreadModel =
      whole.has(logicalId) || (modelRead !== undefined && !modelRead.has(logicalId));
    // the exact paths this run left uncaptured on this resource (unread or not recorded)
    const missed = [...(gaps.get(logicalId) ?? []), ...(uncaptured.get(logicalId) ?? [])];
    const keep = new Set<string>();
    // A name the stamp gains this run: the whole name only when the resource's own model
    // went unread, else exactly the missed paths under it (a recorded, unset or correctly
    // read child is watched as usual).
    if (unreadModel) for (const name of view.gainedNames) keep.add(name);
    else for (const m of missed) if (view.gainedNames.has(topLevelProperty(m))) keep.add(m);
    // A NESTED path the nested stamp gains under an already-stamped name: the same rule —
    // the schema path itself when the model went unread (a `*` step matches any element),
    // else each missed value at or under it, and, for a missed CONTAINER of it (a declined
    // or read-gapped `P[x]` over a gained `P.*.A`), the gained path narrowed to that element.
    if (view.gainedPaths.size > 0) {
      if (unreadModel) for (const p of view.gainedPaths) keep.add(p);
      else
        for (const m of missed) {
          if (freeFormMissed.has(`${logicalId}\0${m}`)) continue; // user map key, never gained
          const sm = toSchemaPath(m);
          if (schemaPathPrefixes(sm).some((p) => view.gainedPaths.has(p))) {
            keep.add(m);
            continue;
          }
          for (const g of view.gainedPaths) {
            if (!g.startsWith(`${sm}.`)) continue;
            const narrowed = narrowUnder(m, g);
            if (narrowed !== undefined) keep.add(narrowed);
          }
        }
    }
    // A previously pending entry NEVER widens: it stays as is while its property (or the
    // nested schema path it sits under) is absent from the current schema, or the model went
    // unread; otherwise it is kept while its own value went uncaptured, narrowed to the
    // element of an uncaptured container of it, and replaced by the narrower missed paths
    // under it — so a record that captures the value (or reads it unset) clears it.
    for (const e of before) {
      const leftSchema =
        !view.inCurrent.has(topLevelProperty(e)) ||
        schemaPathPrefixes(toSchemaPath(e)).some((p) => view.leftPaths.has(p));
      if (leftSchema || unreadModel || !view.pathsKnown) {
        keep.add(e);
        continue;
      }
      for (const m of missed) {
        if (pendingCovers(e, m)) keep.add(m);
        else {
          const narrowed = narrowUnder(m, e);
          if (narrowed !== undefined) keep.add(narrowed);
        }
      }
    }
    // drop an entry another kept entry covers: literal ancestors by prefix probe, plus the few
    // `*` entries by token match (no all-pairs scan on a resource with many pending values)
    const patterns = [...keep].filter((e) => pathTokens(e).includes('*'));
    const coveredByOther = (e: string): boolean => {
      for (let i = 0; i < e.length; i++)
        if ((e[i] === '.' || e[i] === '[') && keep.has(e.slice(0, i))) return true;
      return patterns.some((o) => o !== e && pendingCovers(o, e));
    };
    const minimal = [...keep].sort().filter((e) => !coveredByOther(e));
    if (minimal.length > 0) pending[logicalId] = minimal;
  }
  return {
    ...(Object.keys(stamp).length > 0 && { schemaProperties: stamp }),
    ...(Object.keys(pending).length > 0 && { schemaPropertiesPending: pending }),
    ...(Object.keys(pathStamp).length > 0 && { schemaPropertyPaths: pathStamp }),
  };
}

/**
 * #1637: build the `observedDefaults` entries for this record run. Seeds from THIS run's
 * `atDefault` findings on the curated OBSERVED_DEFAULT_TRACKED_PATHS, then carries forward
 * the previous baseline's entries for resources this run could NOT observe (a `skipped`
 * finding — unread, symmetric with carryForwardUnreadable), so a transient read failure
 * never silently drops the watch. A resource READ this run whose tracked value is ABSENT
 * (already vanished, or a legacy resource that never had it) is deliberately NOT observed —
 * re-recording ACCEPTS the current state, exactly like the recorded-value flow. Returns
 * `{}` (spread to nothing) when empty so old-shaped baselines stay byte-identical.
 */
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

/**
 * #674/#792: build the `recordedPhysicalIds` map (logicalId -> physical id) for the
 * resources being written. Covers every RECORDED logicalId PLUS every snapshot-`complete`
 * resource — the latter so a resource recorded as complete but with ZERO undeclared
 * entries (nothing in `recorded`) still carries its physical id, letting #674's replacement
 * void fire for it too (an out-of-band REPLACEMENT of such a resource must not surface as
 * false "appeared since record" drift; see #792). Prefers the physical id resolved THIS
 * run; falls back to the previous baseline's stored id when this run did not resolve one
 * (a resource skipped / with no physical id must not lose its previously-captured id on
 * re-record — else a later replacement could not be detected). A resource with no known
 * physical id (this run or prior) is simply absent — today's behavior, never invented.
 * Returns `{}` (spread to nothing) when no id is known, so the field stays absent on
 * baselines with no physical ids at all.
 */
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

/**
 * Per-account guard (secondary defense). The baseline filename now embeds the
 * accountId, so a correctly-named file always matches; this guard catches a file
 * that was hand-copied or renamed to the wrong account's path (its `accountId`
 * field would then disagree with the filename it was loaded from). On a mismatch
 * this throws (caller surfaces exit 2). A pre-release file with no accountId field
 * only warns; the next `record` stamps it.
 */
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

// A `generated`-tier path that must nonetheless be SNAPSHOT by `record` and watched —
// the exception to "generated is never recorded". A synthetic content-integrity signal
// (a code/content hash) folds `generated` first-run so a clean deploy stays quiet, but
// its underlying content IS mutable out of band, so the ONLY way to detect a later swap
// is to record the hash and compare (applyBaseline promotes a recorded-value-CHANGED
// generated finding to undeclared drift). Lambda::Function CodeSha256 (#646): the
// function code is writeOnly, so an out-of-band `update-function-code` was invisible.
// Mirror the classify GENERATED_TOPLEVEL_PATHS + revert SYNTHETIC_READ_SIGNAL_PATHS
// entries. (The Lambda::Version CodeSha256 sibling is IMMUTABLE, so it is NOT here — a
// version's hash can never change out of band, nothing to watch.)
const RECORDABLE_GENERATED_PATHS: Record<string, ReadonlySet<string>> = {
  'AWS::Lambda::Function': new Set(['CodeSha256']),
  // #1346: a Glue job's ETL script digest (fetched + hashed from S3 Command.ScriptLocation).
  // Mutable out of band (same-key swap), so watched exactly like the Lambda code hash.
  'AWS::Glue::Job': new Set(['ScriptSha256']),
};
function isRecordableGenerated(f: Finding): boolean {
  return (
    f.tier === 'generated' && (RECORDABLE_GENERATED_PATHS[f.resourceType]?.has(f.path) ?? false)
  );
}

// Per RECORDABLE_GENERATED_PATHS entry: the DECLARED path its content hash is derived from.
// A recorded content hash is only meaningful for the code the template deployed at record
// time — when a LATER deploy legitimately changes that declared source (a new CDK asset key,
// a changed inline ZipFile), CloudFormation pushes new code and the live hash moves WITH the
// template, so the recorded hash is stale, not violated. Fingerprinting the declared source
// at record time lets `applyBaseline` tell the two apart: fingerprint unchanged = the
// template never touched the code, so a moved hash IS an out-of-band swap (surface);
// fingerprint changed = the code was redeployed through IaC (void + re-record nudge).
// The source is ONE declared path (the common case) or, for a hash derived from a PROJECTION
// of sibling declared properties (#1615), an ORDERED TUPLE of paths fingerprinted together.
const RECORDABLE_GENERATED_SOURCE_PATHS: Record<
  string,
  Record<string, string | readonly string[]>
> = {
  // The hash covers whatever `Code` declares: S3Bucket/S3Key/S3ObjectVersion, an inline
  // ZipFile, or an ImageUri — fingerprint the whole object so any code-identity change voids.
  'AWS::Lambda::Function': { CodeSha256: 'Code' },
  // The synthetic script digest is fetched from the declared script location; a deploy that
  // re-points it (a new CDK asset key) changes the content the digest covers.
  'AWS::Glue::Job': { ScriptSha256: 'Command.ScriptLocation' },
  // #1615: the TrustStore CA-bundle digest (#505) is a projection of THREE sibling writeOnly
  // source props — the S3 location of the bundle. Fingerprint the ordered tuple so a legit
  // deploy that re-points the bundle (a new asset key / PEM set) voids the stale recorded
  // hash, while an out-of-band same-location swap (template untouched → tuple unchanged) still
  // surfaces. S3ObjectVersion is optional; an absent member is positionally undefined in the
  // tuple, not dropped, so moving a resolvable sibling still changes the fingerprint.
  'AWS::ElasticLoadBalancingV2::TrustStore': {
    CaCertificatesBundleSha256: [
      'CaCertificatesBundleS3Bucket',
      'CaCertificatesBundleS3Key',
      'CaCertificatesBundleS3ObjectVersion',
    ],
  },
};

// Resolve a single declared source path to its node, or undefined when it does not resolve.
function resolveDeclaredSourcePath(declared: Record<string, unknown>, sourcePath: string): unknown {
  let node: unknown = declared;
  for (const seg of pathSegments(sourcePath)) {
    node = descendDeclared(node, seg);
    if (node === undefined) return undefined;
  }
  return node;
}

/**
 * Fingerprint of a recordable-generated entry's DECLARED SOURCE value (deep key-sorted
 * content hash), or undefined when the (resourceType, path) has no source mapping, no
 * declared model is available, or the source path does not resolve in it — the undefined
 * cases all fall back to today's behavior (never void on unknown). For a TUPLE source
 * (#1615) the ordered projection of each sibling path is fingerprinted; undefined only when
 * EVERY member is unresolvable (an absent optional member is kept positionally, not dropped).
 */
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

/**
 * The recorded keys whose content hash is VOID because its declared source was redeployed
 * through CloudFormation since record (the #1606 stale-source void): a stored fingerprint
 * EXISTS and the current declared source RESOLVES to a different one. Shared by
 * `applyBaseline` and the #1958 deployed-source verifier, which fetches only these.
 */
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

// #1958: the content hashes a voided entry can be VERIFIED for, by hashing the content the
// template deploys. Lambda: its running code lives in Lambda, independent of the S3 asset,
// so the asset object's hash is an independent "expected". #1960: for Glue ScriptSha256 and
// the TrustStore bundle the S3 object IS the live artifact (the swap vector is overwriting
// it), so the expected hash comes from the LOCAL synthesized asset instead.
export const DEPLOYED_SOURCE_VERIFIABLE: Readonly<Record<string, string>> = {
  'AWS::Lambda::Function': 'CodeSha256',
  'AWS::Glue::Job': 'ScriptSha256',
  'AWS::ElasticLoadBalancingV2::TrustStore': 'CaCertificatesBundleSha256',
};

/**
 * Build the `recordedSourceFingerprints` map for the entries being written. For each entry
 * with a source mapping: prefer the PREVIOUS baseline's fingerprint when the entry's VALUE
 * was carried forward unchanged from it (a resource unread this run — e.g. skipped — must
 * keep its hash paired with the template that deployed it, else a re-record after a legit
 * code deploy would pair the OLD hash with the NEW template and resurface the FP);
 * otherwise stamp the CURRENT declared source's fingerprint (falling back to the previous
 * one when the source does not resolve). Returns `{}` (spread to nothing) when no
 * fingerprint is known, so the field stays absent on baselines without any.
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

/** Build the recorded set from a check run's findings: undeclared PROPERTIES plus
 *  out-of-band `added` RESOURCES (PR4 — `added` is the resource-granularity sibling of
 *  undeclared, so `record` snapshots its full live model and a later change to it
 *  surfaces as drift). An `added` entry has the synthesized child logicalId and an
 *  empty `path` (the whole resource is the value); `recordedKey` keeps it unique.
 *  Plus RECORDABLE_GENERATED_PATHS: a `generated` content-hash signal (Lambda
 *  CodeSha256, #646) that folds first-run yet must be recorded so a later swap is seen. */
export function buildRecorded(findings: Finding[]): RecordedEntry[] {
  return (
    findings
      .filter((f) => f.tier === 'undeclared' || f.tier === 'added' || isRecordableGenerated(f))
      // PR4: never snapshot an `added` resource whose full model could not be read this
      // run (`modelReadFailed`) — its `actual` is only the identity snippet, and recording
      // that would false-flag "changed since record" on the next clean (full-model) read.
      .filter((f) => !f.modelReadFailed)
      .map((f) => ({
        logicalId: f.logicalId,
        resourceType: f.resourceType,
        path: f.path,
        // #798 persistence half: a secret-bearing value (a Lambda/CodeBuild env var, EC2
        // LaunchTemplate UserData, EB env option) must NOT be written in plaintext into the
        // git-committed baseline. Store a HASH SENTINEL of the CANONICALIZED value instead —
        // `baselineValueMatches` re-hashes the canonicalized live value to compare, so an
        // unchanged secret stays recorded (record→check clean) while a rotated one re-surfaces
        // as drift. The plaintext never reaches `.cdkrd/baselines/*.json`. Hash the same
        // canonical form the compare path derives so the two hashes align.
        value: isRedactedPath(f.resourceType, f.path)
          ? redactedHashSentinel(canonicalizeBaselineForCompare(f.actual, f.resourceType))
          : f.actual,
      }))
  );
}

/** Stable key uniquely identifying an undeclared finding / recorded entry, for
 *  selective record (the multiselect maps its picks to these keys). */
export function recordedKey(e: { logicalId: string; path: string }): string {
  return `${e.logicalId}::${e.path}`;
}

/**
 * Carry forward previously-recorded entries for resources that this run could NOT
 * read, so a re-`record` does not silently SHRINK the (git-committed) baseline.
 *
 * `buildRecorded` only emits entries for resources observed this run (a `skipped`
 * resource produces no undeclared finding; an `added` resource whose full model
 * failed to read is filtered by `modelReadFailed`). Because `writeBaseline` writes
 * the `recorded` array as the COMPLETE new baseline (full replace, not a merge),
 * an entry absent from this run is permanently dropped — even when the resource was
 * merely unread, not actually changed-to-default. That loses a real recorded value:
 * a later out-of-band change to that property/resource can then no longer be
 * compared against it (it re-reads as unrecorded inventory, not "changed").
 *
 * The READ side (`applyBaseline`) already makes this exact distinction — it refuses
 * to surface a false "removed since record" for `skipped`/`modelReadFailed`
 * resources (unread ≠ gone). This is its symmetric WRITE-side guard: preserve the
 * existing baseline entries for resources unread this run (`skipped`, or a
 * `modelReadFailed` `added` finding). A resource read clean whose undeclared value
 * legitimately returned to its default is NOT unread, so it is correctly dropped; a
 * `deleted` resource is genuinely gone, so it is dropped too.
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
  // #791: a recorded `added` child entry is keyed on the synthesized child id
  // `${parent.logicalId}/${identifier}` (baseline-file.ts / gather.ts), but an enumeration
  // failure emits its `skipped` finding on the PARENT logicalId — so `unreadable.has(id)`
  // never matches the child directly and ALL prior added entries under a throttled parent
  // would be silently DROPPED from the full-replace write (defeating this function for the
  // added tier). Match the child too when its PARENT is unreadable: the child could not be
  // enumerated, so it is unread this run, not gone — carry it forward.
  const isUnread = (e: RecordedEntry): boolean => {
    if (unreadable.has(e.logicalId)) return true;
    const parent = addedChildParentLogicalId(e.logicalId);
    return parent !== undefined && unreadable.has(parent);
  };
  const preserved = prior.filter((e) => isUnread(e) && !present.has(recordedKey(e)));
  return preserved.length === 0 ? recorded : [...recorded, ...preserved];
}

/**
 * #1078: carry forward a previously-recorded entry for a path that is CURRENTLY
 * suppressed by an ignore rule (tier `ignored` this run), so an ignore-era `record`
 * does not silently PRUNE a value the user already endorsed.
 *
 * The `findings` reaching `record` are `applyIgnores`'d first (record.ts /
 * interactive-resolve.ts), so a value with a live ignore rule arrives tier `ignored`
 * — and `buildRecorded` keeps only `undeclared`/`added`, so it produces NO entry.
 * Because `writeBaseline` full-replaces `recorded`, the endorsed entry for that path
 * would vanish from the git-committed baseline (an unexplained deletion to the PR
 * reviewer). Then, when the user later DELETES the rule (the documented un-ignore),
 * the value — unchanged all along — would false-surface as confirmed drift.
 *
 * So for every ignored finding whose path already has an entry in the EXISTING
 * baseline, carry that entry forward. While the rule lives the entry is inert
 * (`applyIgnores` runs AFTER `applyBaseline` everywhere, so ignore keeps winning — the
 * value is never reported); when the rule dies, watching resumes against the real,
 * preserved snapshot (a later genuine change still correctly reports "changed since
 * record"). Only carries an EXISTING entry — a never-recorded ignored path has none to
 * carry, and its completeness demotion (see `computeCompleteResources`) makes the
 * un-ignore land at `unrecorded`, not false "appeared since record".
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
 * The single source of truth for "is this baseline value equal to the current
 * value?". `applyBaseline` (suppress vs surface) and `splitRecordedByBaseline`
 * (unchanged vs changed) MUST share this exact predicate. BOTH sides are
 * re-canonicalized through the CURRENT pipeline so a baseline written under older
 * normalization rules still matches today's canonical live value (R6).
 *
 * #807: canonicalize the CURRENT side too, not just the baseline side. The caller's
 * `currentCanonicalValue` is only canonical at the OUTER value — a free-form-map
 * ENTRY (a Lambda env var, a Glue `Parameters` value, a Docker label) whose value is
 * a JSON- or policy-shaped STRING keeps its ancestry-lost RAW string. Canonicalizing
 * just the baseline side then policy-parses / JSON-minifies / key-sorts that bare
 * string on the recorded side while the live side stays raw, so `deepEqual` is false
 * forever — the predicate is not reflexive (`baselineValueMatches(v, v)` is false)
 * and a re-record never converges. Running the SAME `canonicalizeForCompare` on both
 * sides restores reflexivity for the whole free-form-string class (and composes
 * cleanly with #767's identity-sort case). Idempotency of the pipeline means an
 * already-canonical live value is unchanged, so this never weakens real change
 * detection: two values that differ after canonicalization still compare unequal.
 *
 * #767: `canonicalizeForCompare` only IDENTITY-sorts object arrays (by
 * Key/Id/Name/…), but the live model reaches a DIFFERENT total order — classify's
 * `sortUnorderedSetProps` runs `sortUnorderedObjectArray` (a full CANONICAL-JSON
 * sort) over unordered object-array props, and for an IDENTITY-LESS array the
 * identity-sort is a no-op, so the live `f.actual` lands in canonical-JSON order
 * while the recorded raw baseline stays in template order. `deepEqual` is
 * positional, so those two never converge — a permanent "changed since record" that
 * re-recording can't clear. Re-applying the SAME canonical-JSON sort (deeply) to
 * BOTH sides here drives them to one total order, restoring reflexivity
 * (`baselineValueMatches(v, v)` is true for identity-less arrays too). It is
 * SYMMETRIC and only REORDERS (never merges/drops elements), so two genuinely
 * different values still differ — change detection is preserved. Baseline compare is
 * type-agnostic over UNDECLARED snapshot fragments, which never carry an
 * order-significant declared array, so an order-insensitive sort is safe here.
 */
//
// #766: additionally re-apply the DEEP, ROOT-AGNOSTIC strips the live value passes on its
// way to `f.actual` (AWS-managed-field strip + `aws:*`-tag strip) and pass `resourceType`
// through the shared pipeline, so a baseline recorded under OLDER rules re-canonicalizes to
// match today's freshly-stripped live value — a pure cdkrd UPGRADE no longer resurfaces
// committed baselines as false "changed/removed since record" drift. See
// `canonicalizeBaselineForCompare` for which strips are (and are not) covered. `resourceType`
// is optional: every call site has the recorded entry's / finding's type available and passes
// it, but a type-less call stays correct (the type only tightens WAF/order-significant folds).
// #1267: `path` (the entry's / finding's dotted property path) is threaded through so
// `canonicalizeBaselineForCompare` can seed the AWS-managed-field strip's free-form flag
// when a path segment is a free-form-map parent (UserPoolTags / Environment.Variables /
// …). Without it, a recorded map fragment's USER key that collides with a managed-field
// name (`CreatedBy`, …) is stripped from BOTH sides, hiding a real out-of-band change (an
// FN). Every call site has the entry/finding path at hand and passes it; a path-less call
// stays the pre-#1267 behavior (seed false), so no existing caller changes.
export function baselineValueMatches(
  baselineValue: unknown,
  currentCanonicalValue: unknown,
  resourceType?: string,
  path?: string
): boolean {
  // #798 persistence half: a secret-bearing baseline value is a HASH SENTINEL (record stored
  // the hash of the canonicalized live value, never the plaintext). When either side is a
  // sentinel, compare by HASH: reduce each side to its hash (a sentinel yields its stored
  // hash; a raw value is canonicalized then hashed the same way record did). An unchanged
  // secret hashes equal in every mix — recorded-set-vs-recorded-set (re-record), sentinel-vs-
  // live (check/applyBaseline), and old-plaintext-vs-new-sentinel (the first re-record after
  // upgrade migrates without churn) — while a rotated secret hashes differently and surfaces.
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

// Identity fields for the ELEMENT-LEVEL DELTA display only (R128) — deliberately
// broader than classify's `IDENTITY_FIELDS` (which gate canonicalization + the R98
// nested descent and so must stay corpus-validated). This set is consulted ONLY to
// align a recorded-but-CHANGED undeclared array's elements for the report; the
// finding is already drift either way, so a wider identity set here can only sharpen
// what is shown and can NEVER create a false positive. `PolicyName` is the IAM Role
// inline-Policies case the user hit; `Name` covers the common named-element array.
const DELTA_IDENTITY_FIELDS = ['Key', 'Id', 'AttributeName', 'IndexName', 'PolicyName', 'Name'];

const isPlainObjectArray = (arr: unknown[]): boolean =>
  arr.length > 0 && arr.every((x) => x !== null && typeof x === 'object' && !Array.isArray(x));

// Pick the first identity field that EVERY element on BOTH sides carries as a string
// AND that is UNIQUE within each side. Uniqueness matters: a non-unique key would
// collapse two distinct elements into one map entry and mis-describe the delta — so
// fall back to the whole-array display (undefined) rather than show a wrong delta.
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

/**
 * Element-level delta of a recorded-but-CHANGED undeclared identity-keyed object
 * array (R128) — e.g. an IAM Role's inline Policies keyed by `PolicyName`. Computed
 * for the REPORT only: the finding stays at the whole-array path, so `record` still
 * snapshots the whole array (the property never un-records) and revert is unaffected;
 * this just says WHICH element(s) differ so the report shows the delta instead of
 * dumping the full array. Aligns by a unique identity field present on both sides,
 * then deep-compares matched pairs (so a same-name-but-changed-document element IS
 * still surfaced as `changed`, never missed). Returns undefined when the two sides
 * are not both unique-identity-keyed object arrays, or when nothing actually differs
 * after alignment (e.g. a pure reorder) — the caller then falls back to whole-array
 * display.
 */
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

/**
 * Split a freshly-built recorded set against the existing baseline into the values
 * a human must decide on (`changed` = new path OR value differs) and the values
 * already recorded and unchanged (`unchanged` = same logicalId+path AND value
 * matches by `baselineValueMatches`). With no baseline EVERYTHING is `changed`
 * (the true first record). Entries are matched against `entry.value` which comes
 * from `buildRecorded` (already canonical), so the predicate compares
 * canonical-vs-canonical, exactly like `applyBaseline`.
 */
export function splitRecordedByBaseline(
  recorded: RecordedEntry[],
  baseline: BaselineFile | undefined
): { unchanged: RecordedEntry[]; changed: RecordedEntry[] } {
  if (!baseline) return { unchanged: [], changed: [...recorded] };
  const unchanged: RecordedEntry[] = [];
  const changed: RecordedEntry[] = [];
  for (const entry of recorded) {
    // #793: match on resourceType too — a logicalId reused for a different type must not
    // match the old-type baseline entry (which would falsely read as "unchanged").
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

/**
 * #758: for a `changed` recorded entry (a path already in the baseline whose value differs
 * this run), return the OLD recorded value so the record picker can show a `recorded → live`
 * diff and the user can see WHAT they are blessing. Matches on the same three identity axes as
 * `splitRecordedByBaseline` (#793). Returns `undefined` for a genuinely NEW path (no baseline
 * entry) — the caller then renders a plain "new" row. A sentinel `{ hasRecorded: boolean }` is
 * used rather than a bare `undefined` return so an intentional recorded value of `undefined`/
 * `null` is still distinguishable from "no baseline entry".
 */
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

/**
 * #790: baseline entries that have NO counterpart in the freshly-built recorded set for a
 * resource that was READ CLEANLY this run — i.e. a recorded value reverted to its AWS default
 * (now classified `atDefault`/`generated`, so absent from `buildRecorded`) or a recorded
 * property REMOVED out of band. `check`'s `applyBaseline` force-surfaces these as drift, but a
 * naive re-`record` full-replaces the baseline with only the newly-built set, silently DROPPING
 * these entries — accepting exactly that drift with zero output. They must instead surface in
 * the record flow as explicit "drop this recorded watch?" rows (default UNSELECTED).
 *
 * An entry is a drop-candidate ONLY when its resource was genuinely OBSERVED and the value is
 * genuinely gone — every "the recorded value is stale for a benign reason" case is EXCLUDED so
 * it is never offered for a (misleading) drop:
 *  - resource `skipped`/`modelReadFailed` this run → unread, not gone (carryForwardUnreadable
 *    already preserves these; excluding them here keeps them silently preserved, not offered);
 *  - resource `deleted`, or absent from the current template (`allLogicalIds`) → the resource
 *    itself is gone (#675), a different story than a value reverting;
 *  - path since PROMOTED into the template (declared) → the "clean up your baseline" nudge
 *    (#749/#1079), not an accepted drift;
 *  - path now NAME-STRIPPED by cc-api-strip (an #915/#1251 managed-timestamp variant the user
 *    recorded before an upgrade added the strip) → a stale-baseline artifact (#1274), not a
 *    reverted value;
 *  - the entry is an `added`-resource snapshot (empty path) → reconciled resource-wise, not a
 *    property revert.
 * The remaining entries are true "recorded value reverted-to-default / removed since record".
 * Mirrors the exclusion set `applyBaseline`'s removed-since-record loop already applies.
 */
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
    if (e.path === '') return false; // `added`-resource snapshot, not a property revert
    if (present.has(recordedKey(e))) return false; // still recorded this run (unchanged/changed)
    if (skippedOrUnread.has(e.logicalId)) return false; // unread this run -> not gone
    if (deletedLogical.has(e.logicalId)) return false; // resource deleted -> #675 story
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(e.logicalId)) return false; // #675
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(e.logicalId), e.path)) return false; // promoted
    if (recordedPathIsNameStripped(e.path)) return false; // #1274: name-stripped -> stale, not gone
    return true;
  });
}

/** Selective record: build the recorded set from only the findings whose key is in
 *  `selectedKeys`. Empty set -> []; all keys -> equals buildRecorded(findings). */
export function selectRecorded(findings: Finding[], selectedKeys: Set<string>): RecordedEntry[] {
  return buildRecorded(findings).filter((e) => selectedKeys.has(recordedKey(e)));
}

export interface ApplyBaselineOptions {
  // logicalId -> the resource's CURRENT declared model (the template's `Properties`
  // object). A recorded entry whose path is now DECLARED in the template is the
  // recommended "promote undeclared drift into code" workflow, NOT a removal — folded
  // into a nudge, not a false removal finding. #749 fixed the nested-REMOVAL FN by
  // gating the fold on a TOP-LEVEL path only, which left #1079's twin FP: a NESTED
  // recorded path that the user later declares still surfaced as a false "removed since
  // record" (and revert offered to overwrite the freshly-declared value with the stale
  // snapshot). Carrying the whole declared model — not just its top-level key SET — lets
  // the fold RESOLVE a recorded path (top-level OR nested) against the declared tree:
  // promoted iff the path resolves in the model (see `declaredPathIsPromoted`). An
  // out-of-band nested removal still surfaces because its path does NOT resolve unless
  // the user declared it — in which case the declared-dimension compare owns it.
  declaredByLogical?: Map<string, Record<string, unknown>>;
  // logicalId -> CDK construct path. Used to restore constructPath onto the synthetic
  // "baseline value removed since record" finding so a constructPath-form ignore rule
  // matches it (a RecordedEntry carries no constructPath of its own).
  constructPathByLogical?: Map<string, string>;
  // logicalId -> live physical id. Used to restore physicalId onto the synthetic
  // "baseline value removed since record" finding. A RecordedEntry stores no physical
  // id, and unlike a LIVE finding (which classifyResource stamps with
  // resource.physicalId) this one is synthesized here — so without this it reaches
  // `revert` with NO physical id and buildRevertPlan rejects it ("no physical id"),
  // making a recorded value removed out of band UN-revertable (a real revert FN: the
  // value the user chose to keep disappeared, yet `revert` refuses to restore it).
  physicalIdByLogical?: Map<string, string>;
  // #675: the CURRENT template's full logical-id set. A recorded entry whose logicalId
  // is absent from it belongs to a resource legitimately REMOVED from the template (and
  // deleted by the deploy) — nothing drifted, so it must be folded into a nudge, never
  // surfaced as "baseline value removed since record". Optional: when omitted, the
  // absent-from-template check is skipped (today's behavior).
  allLogicalIds?: Set<string> | string[];
  // #2004: resourceType -> top-level property names of the registry schema fetched THIS run
  // (Desired's `schemaPropertiesByType`). With the baseline's `schemaProperties` stamp, it
  // tells a property AWS added to the schema after the record (in the current schema, not
  // in the stamp) from an out-of-band appearance. Both sides are required: a key in
  // NEITHER is a cdkrd-synthesized or SDK-override reader key that no schema change
  // explains, so it keeps today's "appeared since record" drift. Optional: when omitted,
  // nothing is re-routed (today's behavior).
  currentSchemaProperties?: Record<string, readonly string[]> | undefined;
  // #2004: the same for the NESTED property paths (Desired's `schemaPropertyPathsByType`),
  // read against the baseline's `schemaPropertyPaths` stamp: a sub-property AWS added under
  // an EXISTING property after the record. Optional: omitted, nested values keep today's drift.
  currentSchemaPropertyPaths?: Record<string, readonly string[]> | undefined;
  warn?: (s: string) => void; // stderr note channel for the promotion case
}

// Split a recorded path into its ordered segments in the SAME grammar
// `collectNestedUndeclared` builds them: object steps joined by `.` and array/identity
// steps as `[<id>]`. `Foo.Bar` -> ['Foo','Bar']; `Foo.Bar[id].Baz` -> ['Foo','Bar','id','Baz'].
// The bracket id is used verbatim as a lookup key (matches classify keying elements by their
// identity FIELD value, e.g. a policy statement's StatusCode) and, for a plain declared
// array, tolerated as a fall-through (see `descendDeclared`).
function pathSegments(path: string): string[] {
  return path
    .replace(/\[([^\]]*)\]/g, '.$1')
    .split('.')
    .filter((s) => s.length > 0);
}

// #1274: the SECOND upgrade-asymmetry mechanism of #766 (PR #1205 fixed only the first,
// value-level one). A managed-timestamp NAME VARIANT (`CreateTime`, `UpdateTime`,
// `ModifiedAt`, an #915/#1251 variant) once surfaced as a first-run undeclared FP, so the
// user `record`ed it into the git baseline. A later cdkrd now name-strips that key from the
// live model BEFORE classify (cc-api-strip's `ALWAYS_STRIPPED` / `isManagedTimestampName`),
// so there is NO finding at that path this run — and the removed-since-record loop would
// SYNTHESIZE a false "baseline value removed since record" drift (CI --fail red on a pure
// upgrade, and a `revert` offering to write the STALE timestamp back to AWS). Detect the
// class by REUSING the exact strip walk — build a one-key fragment `{ leaf: value }` and run
// `stripCcApiAwsManagedFields`; if the leaf disappears, today's name-strip deletes it, so the
// recorded path is a stale-baseline artifact, not a real removal. Fold it into the
// "re-run `cdkrd record`" nudge (never a synthetic drift + revert op). This closes the class
// for EVERY future name-strip addition, not just the current variant set.
//
// FREE_FORM_MAP_PARENTS ancestry is respected exactly as canonicalizeBaselineForCompare
// does (#1267/#807): a USER key literally named `CreateTime` INSIDE a free-form map
// (`Environment.Variables.CreateTime`, `UserPoolTags.OwnerId`, …) is real user data whose
// removal IS a real change — so when ANY ancestor segment is a free-form-map parent we seed
// the walk `freeForm=true`, which preserves the leaf (never folds), keeping detection.
function recordedPathIsNameStripped(path: string): boolean {
  const segs = pathSegments(path);
  if (segs.length === 0) return false;
  const leaf = segs[segs.length - 1]!;
  // Numeric array-index leaves are never name-stripped (the strip acts on KEYS, not indices).
  if (/^\d+$/.test(leaf)) return false;
  // Seed from ANCESTOR segments only (a leaf literally named `Variables` is not itself
  // inside a free-form map) — mirrors seedFreeFormFromPath's ancestry test using the same
  // exported FREE_FORM_MAP_PARENTS set.
  const underFreeFormMap = segs.slice(0, -1).some((s) => FREE_FORM_MAP_PARENTS.has(s));
  if (underFreeFormMap) return false; // user data under a free-form map -> real removal
  // A stable, non-null sentinel so the leaf survives the walk UNLESS it is name-stripped.
  const stripped = stripCcApiAwsManagedFields({ [leaf]: '__cdkrd_probe__' });
  return !(leaf in stripped);
}

// #791: the PARENT logicalId of an out-of-band `added` child entry. gather.ts synthesizes
// the child's logicalId as `${parent.logicalId}/${identifier}` (an added child is not in the
// template, so it has no logicalId of its own) — the CC identifier may be composite (e.g.
// `RestApiId|ResourceId|HttpMethod`, pipe-joined, never `/`), and a CloudFormation logical id
// is alphanumeric (never `/`), so the parent is the segment BEFORE the FIRST `/`. Returns
// undefined for an id without a `/` (a top-level property entry, not an added child).
function addedChildParentLogicalId(logicalId: string): string | undefined {
  const slash = logicalId.indexOf('/');
  return slash < 0 ? undefined : logicalId.slice(0, slash);
}

// #1279: the IDENTIFIER portion of an out-of-band `added` child id — everything AFTER the
// first `/` (the parent is everything before it, see `addedChildParentLogicalId`). For
// `Api/res456` -> `res456`; for a COMPOSITE CC identifier `Api/RestApiId|ResourceId` ->
// `RestApiId|ResourceId`. Returns undefined for a top-level property entry (no `/`).
function addedChildIdentifier(logicalId: string): string | undefined {
  const slash = logicalId.indexOf('/');
  return slash < 0 ? undefined : logicalId.slice(slash + 1);
}

// #1279: was a recorded out-of-band `added` child ADOPTED into the template since record
// (via `cdk import`, or re-declared + deployed)? Once adopted, the child enumerator sees it
// in the template and stops emitting `added` for it while the parent reads clean — so the
// #791 "removed since record" branch would wrongly fire a phantom `deleted` drift forever
// for a resource that is alive and now IaC-managed. Adoption is proven when the child's
// identifier matches a template resource's LIVE physical id: compare the FULL composite
// identifier (`RestApiId|ResourceId`) AND its trailing segment (`ResourceId`, the resource's
// own id within the composite) against every live physical id in `physicalIdByLogical`. A
// match on either means the resource is now a template resource — fold it (join the
// replacedStale / removedFromTemplate fold family), never report a phantom deletion. When
// no physical-id map is passed (a caller without #674 wiring) this is a no-op, so today's
// behavior is unchanged.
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

// Descend one segment into a declared node. Object: index by key. Array: index by the
// element's identity-field value (the `[<id>]` grammar) when an element carries a matching
// identity field, else fall back to a numeric index. Returns undefined when the segment
// does not resolve — the signal that the recorded path is NOT declared here.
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

// #1079: is the recorded path (top-level OR nested) now DECLARED in the resource's current
// template model — i.e. the "promote undeclared drift into code" workflow, not a removal?
// Walk `declared` along the recorded path's segments: promoted iff the walk RESOLVES to a
// defined node at the full path, OR reaches a declared LEAF (a non-container value) at an
// intermediate segment — declaring `Foo: <leaf>` OR `Foo: { Bar: … }` moves the whole `Foo`
// subtree to the declared dimension, so the recorded `Foo.Bar` is now redundant intent, not
// a vanished undeclared value. An out-of-band nested REMOVAL (#749's FN) still surfaces: the
// removed value's path does NOT resolve unless the user declared it, and if declared, the
// live≠declared mismatch is the declared tier's job — so we never both swallow it here AND
// miss it there.
function declaredPathIsPromoted(
  declared: Record<string, unknown> | undefined,
  path: string
): boolean {
  if (declared === undefined) return false;
  let node: unknown = declared;
  for (const seg of pathSegments(path)) {
    // A declared leaf reached before the path ends: the whole subtree below it is declared
    // intent, so the deeper recorded path is promoted.
    if (node === null || typeof node !== 'object') return true;
    const next = descendDeclared(node, seg);
    if (next === undefined) return false; // segment absent from the declared model
    node = next;
  }
  return true; // the full path resolved in the declared model
}

export const NEW_SCHEMA_PROPERTY_NOTE =
  'new schema property, not yet recorded (AWS added it to the resource schema; review and record)';

/**
 * #2004: build the test for whether an entry-less undeclared value on a complete resource
 * belongs to a property AWS added to the type's registry schema after the record:
 *  - top level: the baseline stamped the type's schema (`schemaProperties`), the finding's
 *    top-level property is NOT in that stamp, and it IS in the schema fetched this run;
 *  - nested: the type also carries a `schemaPropertyPaths` stamp, and an ancestor-or-self
 *    schema path of the finding (depth >= 2, `[id]` -> `*`) is NOT in it and IS in the
 *    current nested paths. A path beyond what the schema knows (a free-form map key) is never
 *    new by itself, and a type without a nested stamp keeps today's nested drift;
 *  - pending: a value at or under a `schemaPropertiesPending` entry of THIS resource.
 * Any missing input (old baseline, unstamped type, no current schema) is `false`, which keeps
 * today's "appeared since record" drift. Sets are built once per type / logicalId, so each
 * finding costs O(path depth), never a scan of the stamp.
 */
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
  // per logicalId: its pending VALUE paths as a Set (a finding probes its own prefixes), and
  // the few entries carrying a `*` step indexed by their schema path
  type PendingIndex = { literal: Set<string>; patterns: Map<string, string[][]> };
  const byLogical = new Map<string, PendingIndex>();
  const pendingIndex = (logicalId: string): PendingIndex => {
    let idx = byLogical.get(logicalId);
    if (!idx) {
      idx = { literal: new Set(), patterns: new Map() };
      for (const e of ownEntry(baseline.schemaPropertiesPending, logicalId) ?? []) {
        const tokens = pathTokens(e);
        if (!tokens.includes('*')) {
          idx.literal.add(e);
          continue;
        }
        const sp = toSchemaPath(e);
        const list = idx.patterns.get(sp) ?? [];
        list.push(tokens);
        idx.patterns.set(sp, list);
      }
      byLogical.set(logicalId, idx);
    }
    return idx;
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
    // nested: stop at a boundary (a free-form map in any branch, or an unexpanded recursive
    // $ref) in EITHER schema — nothing below what a schema fully knows is new. A key the
    // classifier marked free-form is user data, never a schema path.
    if (t.stampedPaths !== undefined && t.nowPaths !== undefined && f.freeFormKey !== true)
      for (let i = 0; i < prefixes.length; i++) {
        const p = prefixes[i]!;
        if (i > 0 && t.nowPaths.has(p) && !t.stampedPaths.has(p)) return true;
        if (boundary(t.nowPaths, p) || boundary(t.stampedPaths, p)) break;
      }
    // a value the stamp gained while THIS resource's value there went uncaptured (per resource,
    // per path: a recorded or since-unset child of the same property is watched as usual)
    const idx = pendingIndex(f.logicalId);
    if (idx.literal.size > 0) {
      if (idx.literal.has(f.path)) return true;
      for (let i = 0; i < f.path.length; i++) {
        const c = f.path[i];
        if ((c === '.' || c === '[') && idx.literal.has(f.path.slice(0, i))) return true;
      }
    }
    if (idx.patterns.size === 0) return false;
    const tokens = pathTokens(f.path);
    for (const p of prefixes)
      for (const entry of idx.patterns.get(p) ?? []) if (coversTokens(entry, tokens)) return true;
    return false;
  };
}

/**
 * Reconcile undeclared findings against the recorded baseline (per ENTRY, R62):
 *  - an undeclared finding matching an recorded entry (same value) is suppressed;
 *  - an entry whose value changed survives as drift (the recorded contract was
 *    violated);
 *  - a finding with NO entry is drift only when its resource is snapshot-complete
 *    (`completeResources`) — the value APPEARED since record; on any other
 *    resource the user never decided on it, so it is tagged `unrecorded` (an
 *    inventory item, not drift — excluded from the verdict/exit downstream);
 *    #2004: on a complete resource, a value whose top-level property AWS added to the
 *    registry schema after the record (absent from `schemaProperties`, present in
 *    `opts.currentSchemaProperties`) is also `unrecorded`, flagged `newSchemaProperty`;
 *  - with NO baseline at all, every undeclared finding is unrecorded;
 *  - an recorded entry with NO corresponding current undeclared value is reported as
 *    a removal (drift in the other direction — something recorded disappeared),
 *    UNLESS that path has since been DECLARED in the template (promotion to code —
 *    the workflow we recommend — which is noted, not flagged as drift).
 * Non-undeclared findings pass through untouched.
 */
export function applyBaseline(
  findings: Finding[],
  baseline: BaselineFile | undefined,
  opts: ApplyBaselineOptions = {}
): Finding[] {
  // PR4 (option B): an out-of-band `added` resource is the resource-level sibling of an
  // undeclared property — with NO recorded intent (CFn template OR baseline) about it,
  // there is no contract to violate, so an UNRECORDED added resource is inventory, not
  // drift, exactly like an undeclared property with no entry. With no baseline at all,
  // every undeclared value AND every added resource is unrecorded.
  if (!baseline)
    return findings.map((f) =>
      f.tier === 'undeclared' || f.tier === 'added' ? { ...f, unrecorded: true } : f
    );
  const recorded = baseline.recorded;
  const complete = new Set(baseline.completeResources ?? []); // v1 file: nothing complete
  const enumeratedParents = baseline.enumeratedParents ?? []; // pre-#1737 file: no confirms
  const isNewSchemaProperty = newSchemaPropertyTest(
    baseline,
    opts.currentSchemaProperties,
    opts.currentSchemaPropertyPaths
  );
  const kept: Finding[] = [];
  // #675: current template's logical-id set (optional). Recorded entries for a logicalId
  // NOT in it belong to a resource removed from the template — folded, never surfaced.
  const currentLogicalIds =
    opts.allLogicalIds === undefined
      ? undefined
      : Array.isArray(opts.allLogicalIds)
        ? new Set(opts.allLogicalIds)
        : opts.allLogicalIds;
  // #674: a logicalId whose RECORDED physical id differs from the LIVE physical id was
  // REPLACED by a deploy (create-before-delete → new physical id, fresh AWS defaults).
  // Its recorded entries belong to the old, deleted resource, so treat them all as VOID:
  // never a suppression MATCH, never surfaced as "changed since record" drift, never a
  // "removed since record" finding — just a folded nudge. Backward compatible: only void
  // when a recorded id EXISTS and DIFFERS from a KNOWN live id (absent recorded id = old
  // baseline; absent live id = unread this run → fall back to today's behavior).
  const recordedPhysIds = baseline.recordedPhysicalIds ?? {};
  const replacedLogical = new Set<string>();
  for (const [logicalId, recordedId] of Object.entries(recordedPhysIds)) {
    const liveId = opts.physicalIdByLogical?.get(logicalId);
    if (liveId !== undefined && liveId !== recordedId) replacedLogical.add(logicalId);
  }
  // Stale-source void (the property-level sibling of #674): a recordable-generated content
  // hash (Lambda CodeSha256, Glue ScriptSha256) whose recorded DECLARED-SOURCE fingerprint
  // differs from the CURRENT declared source was redeployed through CloudFormation since
  // record — a legit IaC code update moved the live hash with the template, so the recorded
  // hash is stale, not violated. Void the entry (never a suppression match, never "changed
  // since record", never "removed") — the live finding then folds through its `generated`
  // tier and a one-line re-record nudge is emitted below. Fail-safe: only voids when a
  // recorded fingerprint EXISTS (old baselines have none) and the current declared source
  // RESOLVES and differs — an out-of-band swap never touches the template, so its
  // fingerprint matches and the record-keeps-watching contract is fully preserved.
  const sourceRedeployedVoid = sourceRedeployedKeys(baseline, opts.declaredByLogical);
  // #1958: voided entries whose live hash was VERIFIED against the content the template
  // deploys (`Finding.deployedSourceHash`) — `swapped` surfaces as drift, `verified` folds
  // with a nudge that says so. A voided entry in neither set could not be verified and keeps
  // today's void plus a coverage note.
  const sourceSwapped = new Set<string>();
  const sourceVerified = new Set<string>();
  // #793: a logicalId's CURRENT resource type (from the live findings). A recorded entry
  // whose `resourceType` differs from the live type belongs to an OLD resource that was
  // deleted and re-added under the SAME logicalId as a DIFFERENT type (a template refactor
  // that recycled the id). Its recorded values are meaningless against the new type — worse,
  // the synthetic "removed since record" finding would pair the entry's OLD resourceType
  // with the new resource's LIVE physical id, so a revert would issue an op with the wrong
  // TypeName against the new resource. Treat such an entry as VOID, exactly like the #674
  // physical-id-mismatch path. Only voids when a live type is KNOWN and DIFFERS (an unread
  // logicalId has no finding here → no known live type → today's behavior, no void).
  const liveTypeByLogical = new Map<string, string>();
  for (const f of findings) if (f.resourceType) liveTypeByLogical.set(f.logicalId, f.resourceType);
  // #793: an entry is type-VOID when a live type is known for its logicalId and disagrees
  // with the entry's recorded type. Used both at the match sites (so it never suppresses /
  // surfaces against the wrong type) and in the removed-since-record loop below.
  const isTypeVoid = (e: { logicalId: string; resourceType: string }): boolean => {
    const liveType = liveTypeByLogical.get(e.logicalId);
    return liveType !== undefined && liveType !== e.resourceType;
  };
  // #793: match a recorded entry to a finding on logicalId + path AND resource type, so a
  // logicalId reused for a different type never matches old-type entries.
  // The recorded entry for a (logicalId, resourceType, path) — indexed once (the FIRST entry
  // wins, as `recorded.find` did), so a large stack never scans `recorded` per finding.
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
    // #1958: the verifier's stamp is consumed here and never leaves applyBaseline (--json).
    // Unstamped findings pass through by identity.
    const deployedSourceHash = stamped.deployedSourceHash;
    let f = stamped;
    if (deployedSourceHash !== undefined) {
      f = { ...stamped };
      delete f.deployedSourceHash;
    }
    // PR4: reconcile `added` against the baseline as a full mirror of undeclared — but on
    // the WHOLE resource (path ''), not a property. A matching entry whose value is equal
    // is suppressed; a recorded value that CHANGED stays `added` drift with a "changed
    // since record" note + the baseline value on `desired` (so the report shows it); a
    // resource with NO entry is unrecorded inventory (not drift) — UNLESS its parent
    // carries the #1737 `enumeratedParents` marker (its child inventory was recorded
    // complete), in which case the child provably APPEARED after the record and is
    // confirmed drift. The completeResources mechanism itself stays undeclared-only (it
    // is keyed per template resource, and an added child has a synthesized id that never
    // enters allLogicalIds) — the marker is its added-tier, per-PARENT sibling.
    if (f.tier === 'added') {
      const entry = entryFor(f);
      // PR4: the full model could not be read this run — `actual` is only the identity
      // snippet, so we CANNOT decide changed-vs-unchanged. Never false-flag "changed": a
      // recorded resource is suppressed (it was verified before; re-checked next clean
      // run, like a transiently-skipped resource), an un-recorded one stays Not-Recorded.
      if (f.modelReadFailed) {
        if (entry) continue;
        kept.push({ ...f, unrecorded: true });
        continue;
      }
      if (entry && baselineValueMatches(entry.value, f.actual, f.resourceType, f.path)) continue; // recorded, unchanged
      if (entry) {
        kept.push({
          ...f,
          desired: canonicalizeForCompare(entry.value, f.resourceType),
          note: f.note ? `${f.note}; changed since record` : 'changed since record',
        });
        continue;
      }
      // #1737: the parent's child inventory was recorded COMPLETE (`enumeratedParents`
      // marker: its enumerator ran at record time and every then-present out-of-band
      // child was endorsed), so a live child with NO entry provably APPEARED after the
      // record — CONFIRMED drift (it fails `check --fail`), not undecided inventory.
      // Old baselines (no marker) and unmarked parents keep the safe potential-only
      // behavior below; the marker is only stamped by a binary whose enumerator actually
      // scanned the parent, so a cdkrd upgrade that ADDS an enumerator can never
      // false-confirm children that pre-date the record (#764 stays honored).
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
      kept.push({ ...f, unrecorded: true }); // never decided -> not drift
      continue;
    }
    // atDefault AND generated are reconciled alongside undeclared (R86): a value the
    // user already recorded is suppressed whichever undeclared-side tier it lands in
    // today, so a baseline entry whose live value is now classified at-default OR
    // generated does NOT read as "removed" — and a recorded value CHANGED to one of
    // those forms still surfaces as drift (handled below), not folded away. (The three
    // tiers here mirror the `currentPaths` filter at the bottom of this function.)
    if (f.tier !== 'undeclared' && f.tier !== 'atDefault' && f.tier !== 'generated') {
      kept.push(f);
      continue;
    }
    // #674: on a REPLACED resource treat every recorded entry as absent — the snapshot
    // was taken against the old, deleted physical resource, so it must not match/suppress
    // or surface as "changed" against the brand-new one's fresh AWS defaults. The value
    // then folds through the tiers below (an at-default value folds; a genuine non-default
    // value on the new resource is unrecorded, not drift — the user never recorded IT).
    // The stale-source void treats the entry as absent exactly like the #674 replacement
    // void: the live `generated` hash then folds below (never "changed since record"). The
    // nudge note is emitted once from the recorded-entry loop at the bottom.
    const matched = replacedLogical.has(f.logicalId) ? undefined : entryFor(f);
    const sourceRedeployVoided =
      matched !== undefined && sourceRedeployedVoid.has(recordedKey(matched));
    // #1958: the void alone cannot tell "legit redeploy" from "legit redeploy, THEN an
    // out-of-band swap" — both move the recorded hash and the declared source. When the
    // hash of the content the template deploys is known, compare the live hash against it:
    // equal = the redeploy explains the live code (fold, nudge below); different = the live
    // code is NOT what the template deployed, so it was swapped out of band — drift, with
    // the deployed-source hash as `desired` (the recorded one is stale either way).
    if (matched !== undefined && sourceRedeployVoided && deployedSourceHash !== undefined) {
      if (f.actual === deployedSourceHash) {
        sourceVerified.add(recordedKey(matched));
        // #1615: a voided `undeclared` hash (TrustStore) is suppressed, not kept — it has no
        // tier to fold through, exactly as in the unverified case below.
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
    // #1615: a `generated`-tier voided hash (Lambda CodeSha256, Glue ScriptSha256) folds
    // through its own tier below once treated as absent. But a synthetic `undeclared` hash
    // (ELBv2 TrustStore CaCertificatesBundleSha256 — not a `generated` tier) has no such fold:
    // treated as absent it would resurface as "appeared since record" undeclared drift. Suppress
    // it here so the stale hash folds silently; the one-line re-record nudge still fires from the
    // recorded-entry loop below (`sourceRedeployedStale`), exactly as for the generated case.
    if (sourceRedeployVoided && f.tier === 'undeclared') continue;
    const entry = sourceRedeployVoided ? undefined : matched;
    // re-canonicalize the baseline value through the CURRENT pipeline before comparing
    // (f.actual is already canonical from classify): a baseline recorded under older
    // normalization rules still matches today's live, so a cdkrd version bump alone
    // never resurfaces a suppressed value as false drift.
    if (entry && baselineValueMatches(entry.value, f.actual, f.resourceType, f.path)) continue; // recorded, unchanged
    if (entry) {
      // recorded value CHANGED -> drift. This takes PRIORITY over the at-default fold
      // below: a recorded NON-default value reset out of band to the AWS default is a
      // real out-of-band change (e.g. an undeclared MaxSessionDuration recorded at 7200,
      // reset to the 3600 default), so it must surface as drift, not be folded away as
      // inventory. classify tagged today's at-default value `atDefault`, which is NOT a
      // drift tier — force `undeclared` so the changed-from-baseline value is counted as
      // drift. For an identity-keyed object array (IAM inline Policies, …) attach the
      // element-level delta so the report shows WHICH element changed (R128, display-only;
      // the finding still names the whole-array path, so record/revert are unaffected).
      // #758: carry the RECORDED value on `desired` (mirroring the `added` tier at :976), so
      // the recorded→live diff is available to the report / --json / a re-record picker — the
      // user must see WHAT the out-of-band change was, not just the (possibly attacker-set)
      // live value under a bare label.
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
      // No recorded entry and the value equals a known AWS default / an AWS-generated
      // form (the equality gate proved it): folded inventory — never drift, never
      // unrecorded. A genuine change AWAY from it would not match and arrives as tier
      // 'undeclared', handled below; a recorded value changed TO it is the entry branch
      // above (drift).
      kept.push(f);
      continue;
    }
    if (complete.has(f.logicalId) && !replacedLogical.has(f.logicalId)) {
      // the record snapshot covered this whole resource, so this value is new. #674: a
      // REPLACED resource's completeness belongs to the OLD physical resource, so an
      // undeclared value on the new one is NOT "appeared since record" — fall through to
      // unrecorded (the user never recorded the replacement).
      if (isNewSchemaProperty(f)) {
        // #2004: AWS added this property to the type's registry schema AFTER the record and
        // Cloud Control began returning it — the value was always in effect and only became
        // readable, so it is inventory to review, not an out-of-band change. The next record
        // writes its entry and advances the stamp, after which a change is drift as usual.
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
      kept.push({ ...f, unrecorded: true }); // never decided -> not drift
    }
  }
  // removed: recorded entries whose path is no longer present in any current
  // undeclared / at-default / generated finding (R86: a recorded value reclassified to
  // any of those undeclared-side tiers is still PRESENT — reconciled above as either
  // suppressed-unchanged or drift — not "removed"). Must match the reconciliation tier
  // set at the top of the loop, else a recorded value changed to a generated/at-default
  // form would be both surfaced as drift AND double-reported here as removed.
  const currentPaths = new Set(
    findings
      .filter((f) => f.tier === 'undeclared' || f.tier === 'atDefault' || f.tier === 'generated')
      .map((f) => `${f.logicalId}.${f.path}`)
  );
  // R134: baseline entries promoted into the template since record are a "clean up your
  // baseline" nudge, NOT drift — but emitting one note PER entry floods the output (a
  // config-dense stack can have dozens, e.g. every Lambda's LoggingConfig.* once CDK
  // starts declaring them). Collect them and emit ONE folded summary line (the `info:`
  // footer pattern), so a `revert` touching a single op no longer prints 20+ unrelated
  // lines. The fix is the same for every caller: re-run `record` to re-snapshot.
  // A resource that was SKIPPED this run (CC-API gap / transient read error / no
  // physical id — gather emits a `skipped` finding) was NOT observed, so its baseline
  // values are unknown, NOT removed. Excluding it prevents a transient skip from
  // flooding the report with false "baseline value removed since record" drift (its
  // values still exist; we just couldn't read them this run).
  //
  // A resource DELETED out of band already surfaces as a single resource-level
  // `deleted` finding (gather.ts), which SUBSUMES every recorded baseline value it
  // had — the whole resource is gone, so of course each of its values is too. Emitting
  // an extra per-property "baseline value removed" undeclared finding for each is
  // redundant noise that also inflates the drift COUNT (one deletion would read as
  // 1 + N drifts) and, for `revert`, yields un-actionable ops against a resource that
  // no longer exists. Suppress them too; the `deleted` finding carries the drift. (Gated
  // on an actual `deleted` finding, so a removal NOT already reported still surfaces.)
  const skippedLogical = new Set(
    findings.filter((f) => f.tier === 'skipped').map((f) => f.logicalId)
  );
  const deletedLogical = new Set(
    findings.filter((f) => f.tier === 'deleted').map((f) => f.logicalId)
  );
  // #791: the child ids STILL enumerated as `added` this run (the whole-resource `added`
  // findings, keyed on the synthesized `${parent}/${identifier}` id). A recorded added
  // entry whose id is in here still exists — reconciled in the loop above (suppressed or
  // "changed since record"), never "removed". `modelReadFailed` added findings count as
  // present too: the resource EXISTS (only its full model was unreadable this run), so it
  // is unread, not gone.
  const presentAddedLogical = new Set(
    findings.filter((f) => f.tier === 'added').map((f) => f.logicalId)
  );
  // #791: logicalIds POSITIVELY proven READ this run — any finding that is NOT the
  // unread/gone signal (`skipped`/`deleted`). A parent that was gathered and classified
  // emits at least one such finding (undeclared / atDefault / generated / declared / added
  // child …); a parent that was UNREAD emits only a `skipped`/`deleted`. Gap 1 (surfacing
  // an endorsed added child DELETED out of band) fires only when the child's parent is in
  // here — POSITIVE read-proof — so the ambiguous "no signal at all for the parent" case
  // (a degenerate/empty findings input) folds to "unread → carry forward", never a false
  // deletion. This is the precise guard the Gap 1 / Gap 2 interaction needs: a child under a
  // THROTTLED parent (parent `skipped`, absent here) is carried forward, not reported gone.
  const readParentLogical = new Set(
    findings.filter((f) => f.tier !== 'skipped' && f.tier !== 'deleted').map((f) => f.logicalId)
  );
  // A recorded nested undeclared value whose DECLARED parent property is itself
  // drifting this run is subsumed by that `declared` finding: the parent array/object
  // changed (e.g. CloudFront `DistributionConfig.Origins` -> []), so the nested value's
  // disappearance is the SAME real change, not a separate "baseline value removed".
  // Emitting both double-counts the drift and yields an un-actionable revert op against
  // a nested path that no longer exists — the exact class already suppressed for
  // `deleted`/`skipped`. Suppress when a current `declared` finding's path is a prefix
  // of the recorded path (so a sibling NOT under the drifting parent still surfaces).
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
  const removedFromTemplate: string[] = []; // #675
  const replacedStale: string[] = []; // #674
  const typeMismatchStale: string[] = []; // #793
  const adoptedStale: string[] = []; // #1279
  const nameStrippedStale: string[] = []; // #1274
  const sourceRedeployedStale: string[] = []; // stale-source void (legit code redeploy)
  const sourceUnverified: string[] = []; // #1958: void that could not be verified
  for (const a of recorded) {
    // #791: an `added`-resource entry has an empty path (the WHOLE resource is the value)
    // and is reconciled in the loop above when its live child is still enumerated. When it
    // is NOT — the user RECORDED (endorsed) an out-of-band child, and it has since been
    // DELETED out of band — "record KEEPS watching" means that deletion is drift and must
    // surface. But only when the resource is genuinely GONE, not merely UNREAD: an added
    // child is enumerated under its PARENT, so if the parent was SKIPPED / DELETED /
    // model-read-failed this run the enumeration never ran (or was incomplete), and the
    // child is unread, not removed — carryForwardUnreadable preserves it (Gap 2) and we
    // must NOT false-report it deleted here. So surface a DETECT-ONLY finding only when the
    // child is absent from this run's `added` findings AND its parent WAS read. It rides
    // the `deleted` tier so it counts as drift (--fail catches it) yet is NEVER given a
    // restore op — an added resource cannot be "restored" by writing a value; revert routes
    // every `deleted` finding to not-revertable (revert/plan.ts).
    if (a.path === '') {
      if (presentAddedLogical.has(a.logicalId)) continue; // still enumerated -> reconciled above
      const parent = addedChildParentLogicalId(a.logicalId);
      // Fire ONLY on POSITIVE proof the parent was READ this run (a non-skipped/deleted
      // finding on it): the child was enumerable, yet is now absent from `added` -> it was
      // deleted out of band. When the parent is `skipped`/`deleted` (unread/gone) OR gave NO
      // signal at all (a degenerate empty-findings input), the child is unread, not removed —
      // carryForwardUnreadable preserves it (Gap 2), so DO NOT report a false deletion here.
      const parentRead = parent !== undefined && readParentLogical.has(parent);
      if (!parentRead) continue; // unread / no-signal parent -> not "removed" (Gap 2 carries it)
      // #1279: a child disappears from the `added` enumeration for TWO reasons — it was
      // DELETED out of band (#791, the deletion above) OR it was ADOPTED into the template
      // (`cdk import`, or re-declared + deployed), which makes the enumerator stop emitting
      // `added` for it while the parent reads clean. In the adoption case the resource is
      // alive and now IaC-managed, so a synthetic `deleted` drift is a phantom. Distinguish
      // by identifier: if the child's identifier matches a template resource's live physical
      // id, it was adopted — fold it (like replacedStale / removedFromTemplate), never a
      // phantom deletion. The next `record` prunes the entry via the drop-candidate flow.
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
        // no `desired`/`actual` value and no physicalId reconstruction: this is a
        // detect-only signal, never a revert target (the `deleted` tier is not-revertable).
        note: 'recorded added resource removed since record',
      });
      continue;
    }
    // #793: the logicalId now hosts a DIFFERENT resource type (id reused across a refactor),
    // so this entry belongs to the old type. Void it: without this the synthetic "removed
    // since record" finding below would pair the entry's OLD resourceType with the new
    // resource's LIVE physical id, so a revert would issue an op with the wrong TypeName.
    if (isTypeVoid(a)) {
      typeMismatchStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    // #674: the resource was REPLACED by a deploy — this entry belongs to the old,
    // deleted physical resource, so it is void, not "removed since record". Fold it.
    if (replacedLogical.has(a.logicalId)) {
      replacedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    // Stale-source void: the entry's declared source was redeployed through CloudFormation
    // since record, so the recorded hash is void — fold into the nudge whether the live
    // hash finding is present (the common case, checked BEFORE currentPaths so the nudge
    // still fires) or absent (the hash supplement failed this run — must not read as
    // "removed since record" either).
    if (sourceRedeployedVoid.has(recordedKey(a))) {
      // #1958: a detected swap is drift (surfaced above) — never nudge to re-record it.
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
    if (skippedLogical.has(a.logicalId)) continue; // unread this run -> not "removed"
    if (deletedLogical.has(a.logicalId)) continue; // subsumed by the `deleted` finding
    if (underDeclaredDrift(a.logicalId, a.path)) continue; // subsumed by parent declared drift
    // #675: the resource is gone from the CURRENT template entirely (legitimately removed
    // from IaC and deleted by the deploy). It is in neither template nor live AWS —
    // nothing drifted, so fold into a nudge instead of a synthetic "removed since record"
    // finding. Gated on a KNOWN logical-id set (opts.allLogicalIds present) so a caller
    // that does not pass it keeps today's behavior.
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(a.logicalId)) {
      removedFromTemplate.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    // promoted into the template since record → not a removal, just stale baseline.
    // #749 originally gated this on a TOP-LEVEL path only (declaredByLogical carried just
    // the top-level key set), which left #1079: a NESTED recorded path the user later
    // DECLARES kept surfacing as a false "removed since record" (+ a stale-value revert
    // offer). declaredByLogical now carries the whole declared MODEL, so RESOLVE the
    // recorded path (top-level OR nested) against it — promoted iff it resolves. A genuine
    // out-of-band nested REMOVAL still surfaces: its path does not resolve unless declared.
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(a.logicalId), a.path)) {
      promotedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    // #1274: the recorded path's own segment is name-stripped by TODAY's cc-api-strip
    // (a managed-timestamp variant / ALWAYS_STRIPPED field that used to leak as an #915
    // first-run FP the user recorded). It yields no live finding not because it was REMOVED
    // out of band, but because a cdkrd upgrade now strips it before classify. Fold into the
    // stale-baseline nudge instead of a synthetic drift + a revert op writing the stale value
    // back. Free-form-map ancestry is honored inside the helper (a user key IN a free-form map
    // is NOT folded — its removal is a real change).
    if (recordedPathIsNameStripped(a.path)) {
      nameStrippedStale.push(`${a.logicalId}.${a.path}`);
      continue;
    }
    kept.push({
      tier: 'undeclared',
      logicalId: a.logicalId,
      resourceType: a.resourceType,
      // Restore the construct path that every LIVE finding for this resource carries
      // (a RecordedEntry doesn't store it). Without it, a constructPath-form ignore
      // rule — the form `cdkrd ignore` writes by preference — would NOT match this
      // synthetic "removed since record" finding (applyIgnores keys on constructPath
      // when present), so the removal would re-surface despite the ignore.
      ...(opts.constructPathByLogical?.get(a.logicalId) !== undefined && {
        constructPath: opts.constructPathByLogical.get(a.logicalId),
      }),
      // physical id so `revert` can act on it (a synthesized finding has no
      // resource.physicalId source — without this it is rejected as "no physical id").
      ...(opts.physicalIdByLogical?.get(a.logicalId) !== undefined && {
        physicalId: opts.physicalIdByLogical.get(a.logicalId),
      }),
      path: a.path,
      desired: a.value,
      actual: undefined,
      note: 'baseline value removed since record',
    });
  }
  // #1637: observed-default VANISH pass — the third synthesis family (after "removed since
  // record" for recorded values and "recorded added resource removed"). An observedDefaults
  // entry records that a curated top-level path READ AT ITS AWS DEFAULT at record time; if
  // this run the resource was positively READ yet the path yields NO undeclared-side finding
  // at all, the whole value was DELETED out of band (it vanished from the live read — e.g.
  // `aws s3api delete-public-access-block`). Every guard mirrors the recorded-entry loop
  // above, fail-safe toward silence: an unread / gone / replaced / re-typed / declared /
  // read-gapped resource never fires. The restore value is the KNOWN_DEFAULTS pin (what was
  // observed, by construction), so `revert` re-adds it via the existing
  // actual-undefined + desired branch in revert/plan.ts.
  const readGapLogical = new Set(
    findings.filter((f) => f.tier === 'readGap').map((f) => f.logicalId)
  );
  for (const o of baseline.observedDefaults ?? []) {
    if (currentPaths.has(`${o.logicalId}.${o.path}`)) continue; // value still present -> classify owns it
    if (entryByKey.has(entryKey(o.logicalId, o.resourceType, o.path))) continue; // a recorded entry owns the path (its own removed-since-record loop covers it)
    if (skippedLogical.has(o.logicalId)) continue; // unread this run -> not "vanished"
    if (deletedLogical.has(o.logicalId)) continue; // whole resource gone -> `deleted` subsumes
    if (!readParentLogical.has(o.logicalId)) continue; // no POSITIVE read proof -> fail-safe silence
    if (readGapLogical.has(o.logicalId)) continue; // part of the live model unread -> may be behind the gap
    if (isTypeVoid(o)) continue; // logicalId reused for a different type -> stale observation
    if (replacedLogical.has(o.logicalId)) continue; // replaced -> fresh defaults; next record re-observes
    if (currentLogicalIds !== undefined && !currentLogicalIds.has(o.logicalId)) continue; // removed from template
    if (underDeclaredDrift(o.logicalId, o.path)) continue; // subsumed by parent declared drift
    if (declaredPathIsPromoted(opts.declaredByLogical?.get(o.logicalId), o.path)) continue; // declared now -> declared tier owns it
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
      // the restore value for revert: the default that was observed at record time. A pin
      // missing from today's KNOWN_DEFAULTS (table refactor) degrades to detect-only.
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

/**
 * The folded one-line note for recorded content-hash entries whose DECLARED SOURCE was
 * redeployed through CloudFormation since record (a legit IaC code update — the recorded
 * hash is stale, not violated). Until the user re-records, the new code's hash is not
 * being watched, so the nudge matters: a swap AFTER the redeploy is invisible until then.
 * Mirror of formatReplacedStaleNote. Pure + exported for unit tests.
 */
export function formatSourceRedeployedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject =
    n === 1
      ? `baseline entry (${paths[0]}) is a content hash whose`
      : `${n} baseline entries are content hashes whose`;
  return `note: ${subject} declared code was redeployed via CloudFormation since record — re-run \`cdkrd record\` to watch the new code.`;
}

/**
 * #1958: the coverage note for stale-source voids whose live hash could NOT be verified
 * against the deployed source (the asset object was unreadable, or the source is not an S3
 * object) — an out-of-band swap since that redeploy goes unseen until a re-record, and the
 * user must know the CLEAN verdict does not cover it. Pure + exported for unit tests.
 */
export function formatSourceUnverifiedNote(paths: string[]): string {
  return `note: could not verify ${paths.join(', ')} against the content the template deploys (the deployed asset could not be read or matched to a local synthesized asset, or the live hash was not read) — an out-of-band change since that deploy is not detected until \`cdkrd record\` re-runs.`;
}

/**
 * The folded one-line note for baseline entries now declared in the template (R134). One
 * line with a count instead of one line per entry; `record` re-snapshots to clear them.
 * Pure + exported for unit tests.
 */
export function formatPromotedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) is` : `${n} baseline entries are`;
  const them = n === 1 ? 'it' : 'them';
  return `note: ${subject} now declared in the template — re-run \`cdkrd record\` to clean ${them} up.`;
}

/**
 * #675: the folded one-line note for baseline entries whose resource is no longer in
 * the template at all (legitimately removed from IaC and deleted by the deploy). Mirror
 * of formatPromotedStaleNote. Pure + exported for unit tests.
 */
export function formatRemovedFromTemplateNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) belongs` : `${n} baseline entries belong`;
  return `note: ${subject} to resources no longer in the template — re-run \`cdkrd record\` to clean them up.`;
}

/**
 * #674: the folded one-line note for baseline entries recorded against a resource that a
 * deploy has since REPLACED (new physical id). Mirror of formatPromotedStaleNote. Pure +
 * exported for unit tests.
 */
export function formatReplacedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) was` : `${n} baseline entries were`;
  return `note: ${subject} recorded against a resource since REPLACED by a deploy — re-run \`cdkrd record\`.`;
}

/**
 * #793: the folded one-line note for baseline entries whose logicalId now hosts a resource
 * of a DIFFERENT type (the id was recycled across a template refactor). The old-type entries
 * are void against the new resource. Mirror of formatReplacedStaleNote. Pure + exported for
 * unit tests.
 */
export function formatTypeMismatchStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) was` : `${n} baseline entries were`;
  return `note: ${subject} recorded against a resource whose logicalId now has a DIFFERENT type — re-run \`cdkrd record\`.`;
}

/**
 * #1279: the folded one-line note for recorded out-of-band `added` resources that have since
 * been ADOPTED into the template (`cdk import`, or re-declared + deployed) — the child is no
 * longer enumerated as `added`, but its identifier matches a template resource's live physical
 * id, so it is alive and now IaC-managed, not deleted. Mirror of formatReplacedStaleNote. Pure
 * + exported for unit tests.
 */
export function formatAdoptedStaleNote(logicalIds: string[]): string {
  const n = logicalIds.length;
  const subject =
    n === 1
      ? `recorded added resource (${logicalIds[0]}) was`
      : `${n} recorded added resources were`;
  return `note: ${subject} adopted into the template (now IaC-managed) — re-run \`cdkrd record\` to clean up the baseline.`;
}

/**
 * #1274: the folded one-line note for baseline entries whose recorded path is now name-stripped
 * by cc-api-strip (a managed-timestamp variant / ALWAYS_STRIPPED field an OLD cdkrd surfaced as
 * an #915 first-run FP the user recorded). A cdkrd upgrade strips the key before classify, so it
 * yields no live finding — a stale baseline artifact, NOT an out-of-band removal. Folded here so
 * it never becomes a synthetic "removed since record" drift (+ a stale-value revert offer) on a
 * pure upgrade. Mirror of formatReplacedStaleNote. Pure + exported for unit tests.
 */
export function formatNameStrippedStaleNote(paths: string[]): string {
  const n = paths.length;
  const subject = n === 1 ? `baseline entry (${paths[0]}) is` : `${n} baseline entries are`;
  return `note: ${subject} an AWS-managed field cdkrd now strips (recorded by an older version) — re-run \`cdkrd record\` to clean it up.`;
}

/**
 * logicalId -> the resource's declared model, for applyBaseline's promotion check.
 * #1079: carries the WHOLE declared object (not just its top-level key set) so a NESTED
 * recorded path the user later declares is RESOLVED against the declared tree and folded
 * as promoted-to-code, rather than surfacing a false "removed since record". The map
 * feeds ApplyBaselineOptions.declaredByLogical; `applyBaseline` walks it per recorded path
 * via `declaredPathIsPromoted`.
 */
export function declaredKeysByLogical(
  resources: { logicalId: string; declared: Record<string, unknown> }[]
): Map<string, Record<string, unknown>> {
  return new Map(resources.map((r) => [r.logicalId, r.declared]));
}

// logicalId -> construct path, for resources that carry one. Feeds
// ApplyBaselineOptions.constructPathByLogical so the synthetic removed-since-record
// finding can be matched by a constructPath-form ignore rule.
export function constructPathsByLogical(
  resources: { logicalId: string; constructPath?: string | undefined }[]
): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of resources) if (r.constructPath !== undefined) m.set(r.logicalId, r.constructPath);
  return m;
}

// logicalId -> live physical id, for resources that resolved one. Feeds
// ApplyBaselineOptions.physicalIdByLogical so the synthetic removed-since-record
// finding carries a physical id and `revert` can restore the removed value.
export function physicalIdsByLogical(
  resources: { logicalId: string; physicalId?: string | undefined }[]
): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of resources) if (r.physicalId !== undefined) m.set(r.logicalId, r.physicalId);
  return m;
}

/**
 * Warn (never error) when the baseline predates snapshot tracking (schema v1, no
 * `completeResources`): nothing is snapshot-complete, so values that appeared
 * since record read as UNRECORDED instead of drift until the next `record`
 * upgrades the file (R62).
 */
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

/**
 * Warn (never error) when the baseline was captured against a different template
 * version than the one now deployed — the recorded set may be stale. Skipped in
 * --pre-deploy mode (the synth template legitimately differs from the deployed one).
 */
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
