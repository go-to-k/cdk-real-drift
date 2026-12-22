import { CloudControlClient } from '@aws-sdk/client-cloudcontrol';
import { CloudFormationClient, DescribeStacksCommand } from '@aws-sdk/client-cloudformation';
import { confirm, isCancel } from '@clack/prompts';
import {
  type ApplyBaselineOptions,
  recordedKey,
  applyBaseline,
  type BaselineFile,
  baselineOnlyEntries,
  buildRecorded,
  carryForwardIgnored,
  carryForwardUnreadable,
  checkBaselineAccount,
  constructPathsByLogical,
  declaredKeysByLogical,
  declaredSourceFingerprint,
  loadBaseline,
  physicalIdsByLogical,
  type RecordedEntry,
  recordedValueForChanged,
  selectRecorded,
  splitRecordedByBaseline,
  writeBaseline,
} from '../baseline/baseline-file.js';
import { annotateDeployedSourceHashes } from '../read/deployed-source-hash.js';
import type { LocalAssetHashes } from '../synth/local-assets.js';
import {
  addIgnoreRules,
  applyIgnores,
  type CdkrdConfig,
  ignoreRuleFor,
} from '../config/config-file.js';
import { withinStackPath } from '../construct-path.js';
import { isStrictCoverageGapFinding } from '../diff/coverage-gap.js';
import { sanitizeForTerminal } from '../report/report.js';
import { redactValue } from '../report/redact.js';
import { style } from '../report/style.js';
import { bulkMultiselect } from './bulk-multiselect.js';
import { CLIENT_TIMEOUTS } from '../read/client-config.js';
import { CC_IDENTIFIER_ADAPTERS } from '../read/router.js';
import {
  applyRevertDelete,
  applyRevertDeletes,
  applyRevertDeleteSdk,
  applyRevertItem,
} from '../revert/apply.js';
import {
  buildRevertPlan,
  isContractOp,
  maskReadGapKeysOf,
  rejectedEmptyStripOps,
  type RevertItem,
  type RevertPlan,
  tagPreservingOps,
  sdkRevertedOverrideReadablePaths,
  writeOnlyReincludeOps,
} from '../revert/plan.js';
import { errorText, type RetryOptions, retryTransient } from '../revert/transient.js';
import { resolveSdkWriter, SDK_DELETERS } from '../revert/writers.js';
import { deepEqual } from '../diff/drift-calculator.js';
import type { Finding, SchemaInfo } from '../types.js';
import { type Desired } from '../desired/template-adapter.js';
import { buildSiblingSgRules, type GatherResult, regatherTouched } from './gather.js';

// Unrecorded values await a decision: never count them as drift or in the convergence check.
const isDrift = (f: Finding): boolean =>
  (f.tier === 'deleted' ||
    f.tier === 'added' ||
    f.tier === 'declared' ||
    f.tier === 'undeclared') &&
  !f.unrecorded;
const driftCount = (findings: Finding[]): number => findings.filter(isDrift).length;
const unrecordedCount = (findings: Finding[]): number =>
  findings.filter((f) => f.unrecorded === true).length;

// Must match keyOf in interactive-resolve.ts: its keys arrive in selectedFindingKeys.
const findingKeyOf = (f: Finding): string =>
  `${f.logicalId}::${f.path}${f.attributeKey !== undefined ? `[${f.attributeKey}]` : ''}`;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function stackLabel(stackName: string, region: string): string {
  return `${stackName} (${region})`;
}

export function warnStackStatus(stackName: string, warning: string | undefined): void {
  if (warning) console.error(`warning: ${stackName}: ${warning}`);
}

export async function stackInProgressRefusal(
  stackName: string,
  region: string
): Promise<string | undefined> {
  let status: string | undefined;
  try {
    const cfn = new CloudFormationClient({ region, ...CLIENT_TIMEOUTS });
    const res = await cfn.send(new DescribeStacksCommand({ StackName: stackName }));
    status = res.Stacks?.[0]?.StackStatus;
  } catch {
    // Fail-open on a re-read error: only a confirmed in-progress state refuses the revert.
    return undefined;
  }
  if (status?.endsWith('_IN_PROGRESS')) {
    return `refusing to write to AWS — ${stackName} is mid-operation (${status}). A revert now would fight the in-flight deploy/update. Wait for the stack to settle, then re-run.`;
  }
  return undefined;
}

export function revertConfirmMessage(
  stackName: string,
  region: string,
  opCount: number,
  notRevertableCount: number,
  deleteCount = 0
): string {
  const scope =
    notRevertableCount > 0
      ? ` Only the ${opCount} selected op(s) are written — the ${notRevertableCount} NOT-revertable finding(s) are untouched.`
      : '';
  const del =
    deleteCount > 0 ? ` ${deleteCount} of these DELETE(S) a whole out-of-band resource.` : '';
  return `Apply ${opCount} revert op(s) to ${stackLabel(stackName, region)}? This WRITES to AWS.${del}${scope}`;
}

export function formatSurvivingDrift(remaining: Finding[], stackName = '', cap = 10): string[] {
  const idOf = (f: Finding): string =>
    f.constructPath ? withinStackPath(f.constructPath, stackName) : f.logicalId;
  const lines = remaining
    .slice(0, cap)
    .map((f) => `  - ${idOf(f)}${f.path ? `.${f.path}` : ''} (${f.tier})`);
  if (remaining.length > cap)
    lines.push(`  ... and ${remaining.length - cap} more — run \`cdkrd check\` for the full list`);
  return lines;
}

export function recordSelectMessage(
  stackName: string,
  region: string,
  foldedCount = 0,
  newSchemaCount = 0
): string {
  const fold =
    foldedCount > 0
      ? `; +${foldedCount} folded sub-key(s) ALWAYS recorded too (--verbose to itemize)`
      : '';
  const auto =
    newSchemaCount > 0
      ? `; +${newSchemaCount} new schema property value(s) recorded automatically`
      : '';
  return `${stackLabel(stackName, region)}: select undeclared value(s) to record (unselected stay reported)${fold}${auto}`;
}

export function newSchemaPropertyKeys(
  findings: Finding[],
  existing: BaselineFile | undefined,
  desired: Pick<Desired, 'resources' | 'schemaPropertiesByType' | 'schemaPropertyPathsByType'>
): Set<string> {
  if (!existing) return new Set();
  return new Set(
    applyBaseline(findings, existing, revertBaselineOpts(desired))
      .filter((f) => f.newSchemaProperty === true)
      .map((f) => recordedKey(f))
  );
}

export function recordDropMessage(stackName: string, region: string): string {
  return `${stackLabel(stackName, region)}: recorded value(s) reverted-to-default / removed since record — select to DROP from the baseline (unselected stay watched & reported)`;
}

/**
 * Display-only: redact secrets before truncating, and terminal-sanitize every form, strings
 * included.
 */
export function previewValue(resourceType: string, path: string, v: unknown, max = 40): string {
  const masked = redactValue(resourceType, path, v);
  let s: string;
  try {
    s = typeof masked === 'string' ? masked : JSON.stringify(masked);
  } catch {
    s = String(masked);
  }
  if (s === undefined) s = String(masked);
  s = sanitizeForTerminal(s);
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function changedRecordLabel(
  entry: { logicalId: string; path: string; value: unknown; resourceType: string },
  recordedValue: { hasRecorded: boolean; recordedValue: unknown },
  sourceRedeployed = false
): string {
  const id = entry.path
    ? `${entry.logicalId}.${entry.path}`
    : `${entry.logicalId} (added resource)`;
  if (!recordedValue.hasRecorded) return id;
  const recorded = previewValue(entry.resourceType, entry.path, recordedValue.recordedValue);
  const live = previewValue(entry.resourceType, entry.path, entry.value);
  if (sourceRedeployed)
    return `${id} (declared source redeployed via CloudFormation — refreshing watch: ${recorded} → ${live})`;
  return `${id} (changed since record: ${recorded} → ${live})`;
}

export function isRecordedSourceRedeployed(
  entry: { logicalId: string; path: string; resourceType: string },
  existing: BaselineFile | undefined,
  declaredByLogical: Map<string, Record<string, unknown>>,
  findings: Finding[] = []
): boolean {
  const storedFp = existing?.recordedSourceFingerprints?.[recordedKey(entry)];
  if (storedFp === undefined) return false;
  const live = findings.find(
    (f) =>
      f.logicalId === entry.logicalId &&
      f.path === entry.path &&
      f.resourceType === entry.resourceType
  );
  if (live?.deployedSourceHash !== undefined && live.actual !== live.deployedSourceHash)
    return false;
  const currentFp = declaredSourceFingerprint(
    entry.resourceType,
    entry.path,
    declaredByLogical.get(entry.logicalId)
  );
  return currentFp !== undefined && currentFp !== storedFp;
}

export function dropRecordLabel(entry: { logicalId: string; path: string }): string {
  const id = entry.path
    ? `${entry.logicalId}.${entry.path}`
    : `${entry.logicalId} (added resource)`;
  return `${id} (reverted-to-default / removed since record — drop from baseline?)`;
}

export function splitFoldedNested<T extends { logicalId: string; path: string }>(
  changed: T[],
  findings: Finding[],
  expandNested: boolean | undefined
): { standout: T[]; folded: T[] } {
  if (expandNested) return { standout: changed, folded: [] };
  const nestedKeys = new Set(
    findings
      .filter((f) => f.nested === true && f.tier === 'undeclared' && !f.freeFormKey)
      .map((f) => `${f.logicalId}::${f.path}`)
  );
  const isFolded = (e: T): boolean => nestedKeys.has(`${e.logicalId}::${e.path}`);
  return { standout: changed.filter((e) => !isFolded(e)), folded: changed.filter(isFolded) };
}

export function recordScopeNote(stackName: string, findings: Finding[]): string | undefined {
  const n = findings.filter((f) => f.tier === 'declared' || f.tier === 'deleted').length;
  if (n === 0) return undefined;
  return `note: ${stackName}: record snapshotted undeclared + added state into the baseline only — ${n} declared/deleted drift NOT approved (it still reports as drift; resolve with cdkrd revert, cdkrd ignore, or cdk deploy).`;
}

export function recordOutcomeMessage(
  stackName: string,
  path: string,
  count: number,
  refreshedOnly: boolean,
  hadPriorBaseline: boolean
): string {
  if (refreshedOnly)
    return `${stackName}: nothing new to record — baseline refreshed (${count} unchanged value(s))`;
  if (!hadPriorBaseline && count === 0)
    return `${stackName}: baseline initialized — ${path} (no undeclared values to record; this stack is now tracked — future out-of-band changes report as drift)`;
  return `baseline written: ${path} (${count} recorded entry(ies))`;
}

export function revertSelectOptions(
  plan: RevertPlan
): { value: string; label: string; selected: boolean }[] {
  const options: { value: string; label: string; selected: boolean }[] = [];
  for (const item of plan.items) {
    for (const op of item.ops) {
      // Contract ops are never selectable rows; filterRevertPlan carries them with their item's
      // real ops.
      if (isContractOp(op)) continue;
      const marker = item.kind === 'delete' ? ' (DELETE)' : op.op === 'remove' ? ' (REMOVE)' : '';
      options.push({
        value: revertOpKey(item, op),
        label: `${item.displayId}: ${op.human}${marker}`,
        selected: false,
      });
    }
  }
  return options;
}

function revertOpKey(item: RevertItem, op: RevertItem['ops'][number]): string {
  // ELB attribute-bag ops share one op.path; attributeKey keeps their rows distinct.
  const attr = op.attributeKey !== undefined ? `${op.attributeKey}` : '';
  return `${item.logicalId}${item.kind}${op.path}${attr}`;
}

/**
 * A contract op rides with any item keeping a real op (CC validation fails without it) and is
 * never sent alone.
 */
export function filterRevertPlan(plan: RevertPlan, picked: Set<string>): RevertPlan {
  const refused: RevertPlan['notRevertable'] = [];
  const items = plan.items
    .map((item) => {
      const realSelected = item.ops.filter(
        (op) => !isContractOp(op) && picked.has(revertOpKey(item, op))
      );
      if (realSelected.length === 0) return { ...item, ops: [] };
      const real = item.ops.filter((op) => !isContractOp(op));
      if (item.ops.some((op) => op.atomicPaths) && realSelected.length < real.length) {
        refused.push({
          displayId: item.displayId,
          resourceType: item.resourceType,
          path: real.map((op) => op.path.replace(/^\//, '')).join(', '),
          reason:
            'these properties revert only together, in one call — select all of their rows or none; nothing is written for any of them',
        });
        return { ...item, ops: [] };
      }
      const contract = item.ops.filter(isContractOp);
      return { ...item, ops: [...contract, ...realSelected] };
    })
    .filter((item) => item.ops.length > 0);
  return { items, notRevertable: [...plan.notRevertable, ...refused] };
}

export function revertSelectMessage(stackName: string, region: string): string {
  return `${stackLabel(stackName, region)}: select the op(s) to revert (unselected are not written)`;
}

export function realOpCount(plan: RevertPlan): number {
  return plan.items.reduce(
    (n, i) => n + i.ops.filter((op) => !isContractOp(op) || op.listed === true).length,
    0
  );
}

export interface RecordStackParams {
  stackName: string;
  region: string;
  desired: Desired;
  localAssets?: LocalAssetHashes | undefined;
  findings: Finding[];
  yes: boolean;
  interactive: boolean;
  preselectedKeys?: Set<string>;
  notAutoRecordKeys?: Set<string>;
  expandNested?: boolean;
  json?: boolean;
}

export interface RecordResult {
  wrote: boolean;
  refused: boolean;
  count?: number;
  path?: string;
}

export function revertBaselineOpts(
  desired: Pick<Desired, 'resources' | 'schemaPropertiesByType' | 'schemaPropertyPathsByType'>
): ApplyBaselineOptions {
  return {
    declaredByLogical: declaredKeysByLogical(desired.resources),
    physicalIdByLogical: physicalIdsByLogical(desired.resources),
    constructPathByLogical: constructPathsByLogical(desired.resources),
    allLogicalIds: desired.resources.map((r) => r.logicalId),
    currentSchemaProperties: desired.schemaPropertiesByType,
    currentSchemaPropertyPaths: desired.schemaPropertyPathsByType,
  };
}

export async function recordStack(p: RecordStackParams): Promise<RecordResult> {
  const { stackName, region, desired, yes, interactive, preselectedKeys, expandNested } = p;
  const existing = await loadBaseline(stackName, desired.accountId, region);
  const findings = await annotateDeployedSourceHashes(
    p.findings,
    existing,
    desired.resources,
    region,
    { localAssets: p.localAssets }
  );
  // Check the account before using `existing`: writeBaseline re-stamps accountId and would launder
  // a mismatch.
  if (existing) checkBaselineAccount(existing, desired.accountId, stackName);
  const newSchemaKeys = newSchemaPropertyKeys(findings, existing, desired);
  for (const k of p.notAutoRecordKeys ?? []) newSchemaKeys.delete(k);
  const autoRecordedNote = (n: number): void => {
    if (n > 0)
      console.error(
        `note: ${stackName}: +${n} new schema property value(s) recorded automatically`
      );
  };
  if (!yes && existing)
    console.error(
      `note: ${stackLabel(stackName, region)}: will overwrite the existing baseline file on confirm (nothing written yet; it is git-tracked — review the diff afterwards). Pass --yes to silence.`
    );
  // Carry forward unread and ignore-suppressed entries: writeBaseline full-replaces the baseline.
  let recorded = carryForwardIgnored(
    carryForwardUnreadable(buildRecorded(findings), existing, findings),
    existing,
    findings
  );
  // Baseline-only entries stay in the baseline unless explicitly dropped; a full replace would
  // lose them.
  const dropCandidates: RecordedEntry[] = baselineOnlyEntries(recorded, existing, findings, {
    declaredByLogical: declaredKeysByLogical(desired.resources),
    allLogicalIds: desired.resources.map((r) => r.logicalId),
  });
  const droppedKeys = new Set<string>();
  if (yes && existing) {
    const declaredModel = declaredKeysByLogical(desired.resources);
    const { changed } = splitRecordedByBaseline(recorded, existing);
    const changedExisting = changed.filter((e) => recordedValueForChanged(e, existing).hasRecorded);
    const redeployedViaCfn = changedExisting.filter((e) =>
      isRecordedSourceRedeployed(e, existing, declaredModel, findings)
    );
    const redeployedKeys = new Set(redeployedViaCfn.map((e) => recordedKey(e)));
    const changedOob = changedExisting.filter((e) => !redeployedKeys.has(recordedKey(e)));
    if (changedOob.length > 0)
      console.error(
        `note: ${stackName}: --yes accepted ${changedOob.length} recorded value(s) CHANGED out of band since record (review the baseline diff): ` +
          changedOob.map((e) => `${e.logicalId}.${e.path}`).join(', ')
      );
    if (redeployedViaCfn.length > 0)
      console.error(
        `note: ${stackName}: --yes refreshed ${redeployedViaCfn.length} recorded content hash(es) whose declared source was redeployed via CloudFormation since record (not an out-of-band change): ` +
          redeployedViaCfn.map((e) => `${e.logicalId}.${e.path}`).join(', ')
      );
    autoRecordedNote(recorded.filter((e) => newSchemaKeys.has(recordedKey(e))).length);
    if (dropCandidates.length > 0)
      console.error(
        `note: ${stackName}: --yes PRESERVED ${dropCandidates.length} recorded watch(es) whose value reverted-to-default / was removed since record (they still report as drift; re-run interactively to drop them)`
      );
  }
  let refreshedOnly = false;
  if (!yes && (recorded.length > 0 || dropCandidates.length > 0)) {
    if (!interactive) {
      console.error(
        `error: record needs a decision — pass --yes to record ALL undeclared values, or run interactively`
      );
      return { wrote: false, refused: true };
    }
    const { unchanged, changed } = splitRecordedByBaseline(recorded, existing);
    if (unchanged.length > 0)
      console.error(
        `note: ${stackName}: keeping ${unchanged.length} already-recorded unchanged value(s)`
      );
    if (changed.length === 0) {
      recorded = unchanged;
      refreshedOnly = dropCandidates.length === 0;
    } else {
      let picked: string[];
      if (preselectedKeys) {
        picked = changed
          .map((e) => recordedKey(e))
          .filter((k) => preselectedKeys.has(k) || newSchemaKeys.has(k));
        autoRecordedNote(
          changed.filter(
            (e) => newSchemaKeys.has(recordedKey(e)) && !preselectedKeys.has(recordedKey(e))
          ).length
        );
      } else {
        const autoNew = changed.filter((e) => newSchemaKeys.has(recordedKey(e)));
        const { standout, folded } = splitFoldedNested(
          changed.filter((e) => !newSchemaKeys.has(recordedKey(e))),
          findings,
          expandNested
        );
        if (standout.length === 0) {
          const what = [
            ...(folded.length > 0 ? [`${folded.length} undeclared sub-key value(s)`] : []),
            ...(autoNew.length > 0 ? [`${autoNew.length} new schema property value(s)`] : []),
          ].join(' and ');
          const proceed = await confirm({
            message: `${stackLabel(stackName, region)}: record ${what}? (--verbose to itemize each)`,
            initialValue: true,
          });
          if (isCancel(proceed) || !proceed) {
            console.error(`note: ${stackName}: record cancelled — baseline unchanged`);
            return { wrote: false, refused: false };
          }
          picked = changed.map((e) => recordedKey(e));
        } else {
          const declaredModel = declaredKeysByLogical(desired.resources);
          const fromPrompt = await bulkMultiselect(
            recordSelectMessage(stackName, region, folded.length, autoNew.length),
            standout.map((e) => {
              const rec = recordedValueForChanged(e, existing);
              const redeployed = isRecordedSourceRedeployed(e, existing, declaredModel, findings);
              return {
                value: recordedKey(e),
                label: changedRecordLabel(e, rec, redeployed),
                selected: !rec.hasRecorded,
              };
            })
          );
          if (fromPrompt === undefined) {
            console.error(`note: ${stackName}: record cancelled — baseline unchanged`);
            return { wrote: false, refused: false };
          }
          picked = [
            ...fromPrompt,
            ...folded.map((e) => recordedKey(e)),
            ...autoNew.map((e) => recordedKey(e)),
          ];
        }
      }
      const selectedChanged = selectRecorded(findings, new Set(picked));
      recorded = [...unchanged, ...selectedChanged];
    }
    if (dropCandidates.length > 0 && !preselectedKeys) {
      const dropPrompt = await bulkMultiselect(
        recordDropMessage(stackName, region),
        dropCandidates.map((e) => ({
          value: recordedKey(e),
          label: dropRecordLabel(e),
          selected: false,
        }))
      );
      if (dropPrompt === undefined) {
        console.error(`note: ${stackName}: record cancelled — baseline unchanged`);
        return { wrote: false, refused: false };
      }
      for (const key of dropPrompt) droppedKeys.add(key);
      refreshedOnly = false;
    }
    recorded = [...recorded, ...dropCandidates.filter((e) => !droppedKeys.has(recordedKey(e)))];
    if (recorded.length === 0 && !preselectedKeys) {
      const proceed = await confirm({
        message: `${stackLabel(stackName, region)}: record nothing? This writes an EMPTY baseline — every undeclared value stays reported as unrecorded.`,
        initialValue: false,
      });
      if (isCancel(proceed) || !proceed) {
        console.error(`note: ${stackName}: record cancelled — baseline unchanged`);
        return { wrote: false, refused: false };
      }
    }
  }
  const presentKeys = new Set(recorded.map(recordedKey));
  for (const e of dropCandidates)
    if (!droppedKeys.has(recordedKey(e)) && !presentKeys.has(recordedKey(e))) recorded.push(e);
  const { path, count } = await writeBaseline(
    stackName,
    region,
    desired.accountId,
    findings,
    desired.rawTemplate,
    recorded,
    {
      allLogicalIds: desired.resources.map((r) => r.logicalId),
      previous: existing,
      physicalIdByLogical: physicalIdsByLogical(desired.resources),
      enumeratedParents: desired.childScanComplete,
      schemaProperties: desired.schemaPropertiesByType,
      schemaPropertyPaths: desired.schemaPropertyPathsByType,
      templateTypeByLogical: new Map(desired.resources.map((r) => [r.logicalId, r.resourceType])),
      declaredByLogical: declaredKeysByLogical(desired.resources),
    }
  );
  if (!p.json)
    console.log(style.ok(recordOutcomeMessage(stackName, path, count, refreshedOnly, !!existing)));
  const scopeNote = recordScopeNote(stackName, findings);
  if (scopeNote) console.error(scopeNote);
  return { wrote: true, refused: false, count, path };
}

export interface IgnoreStackParams {
  stackName: string;
  findings: Finding[];
  yes: boolean;
  interactive: boolean;
  accountId?: string | undefined;
  region?: string | undefined;
  json?: boolean;
}

export interface IgnoreResult {
  wrote: boolean;
  refused: boolean;
  added: number;
  path?: string;
}

export function ignoreSelectMessage(stackName: string, region: string, gaps = 0): string {
  const base = `${stackLabel(stackName, region)}: select drift to ignore — stops reporting it (writes .cdkrd/ignore.yaml)`;
  return gaps > 0
    ? `${base}; a [coverage gap] row is ACKNOWLEDGED instead — still listed, no longer fails --strict (once the read succeeds, the rule ignores drift there too — remove it after granting the read)`
    : base;
}

const ignoreFindingKey = (f: Finding): string =>
  f.tier === 'skipped' || f.tier === 'readGap'
    ? `${f.tier}::${f.logicalId}::${f.path}`
    : `${f.logicalId}::${f.path}`;

export function ignoreSelectOptions(
  ignorable: Finding[],
  stackName = ''
): { value: string; label: string; selected: boolean }[] {
  return ignorable.map((f) => {
    const id = f.constructPath ? withinStackPath(f.constructPath, stackName) : f.logicalId;
    return {
      value: ignoreFindingKey(f),
      label: `${id}${f.path ? `.${f.path}` : ''} ${ignoreRowKind(f)}`,
      selected: false,
    };
  });
}

export function acknowledgeableGaps(findings: Finding[]): Finding[] {
  return findings.filter((f) => isStrictCoverageGapFinding(f));
}

function ignoreRowKind(f: Finding): string {
  if (f.tier === 'skipped') {
    const why = f.note ? `: ${sanitizeForTerminal(f.note).slice(0, 80)}` : '';
    return `[coverage gap — resource not read${why}]`;
  }
  if (f.tier === 'readGap')
    return f.path
      ? '[coverage gap — property read failed]'
      : '[coverage gap — resource read failed]';
  return `(${f.tier})`;
}

export async function ignoreStack(p: IgnoreStackParams): Promise<IgnoreResult> {
  const { stackName, findings, yes, interactive, accountId = '', region = '' } = p;
  const ignorable = findings.filter(
    (f) => f.tier === 'declared' || f.tier === 'undeclared' || f.tier === 'added'
  );
  // Only the interactive picker may acknowledge coverage gaps; --yes must never disarm the
  // --strict gate.
  const gaps = acknowledgeableGaps(findings);
  const pickGaps = !yes && interactive && gaps.length > 0;
  if (gaps.length > 0 && !pickGaps)
    console.error(
      `note: ${stackName}: ${gaps.length} coverage gap(s) left unacknowledged — only the interactive picker acknowledges a gap (run \`cdkrd ignore ${stackName}\` in a terminal without --yes)`
    );
  if (ignorable.length === 0 && !pickGaps) {
    if (!p.json) console.log(style.clean(`${stackName}: no ignorable drift to ignore.`));
    return { wrote: false, refused: false, added: 0 };
  }
  let chosen = ignorable;
  if (!yes) {
    if (!interactive) {
      console.error(
        `error: ignore needs a decision — pass --yes to ignore ALL shown drift, or run interactively`
      );
      return { wrote: false, refused: true, added: 0 };
    }
    const offered = [...ignorable, ...gaps];
    const picked = await bulkMultiselect(
      ignoreSelectMessage(stackName, region, gaps.length),
      ignoreSelectOptions(offered, stackName)
    );
    if (picked === undefined) {
      console.error(`note: ${stackName}: ignore cancelled — config unchanged`);
      return { wrote: false, refused: false, added: 0 };
    }
    const set = new Set(picked);
    chosen = offered.filter((f) => set.has(ignoreFindingKey(f)));
    if (chosen.length === 0) {
      console.error(`note: ${stackName}: nothing selected — config unchanged`);
      return { wrote: false, refused: false, added: 0 };
    }
  }
  const { path, added, alreadyPresent } = await addIgnoreRules(
    chosen.map((f) => ignoreRuleFor(f, stackName, accountId, region))
  );
  if (!p.json) {
    if (added.length > 0) {
      const dup = alreadyPresent.length > 0 ? `, ${alreadyPresent.length} already present` : '';
      console.log(style.ok(`ignore rule(s) added: ${path} (${added.length} new${dup})`));
    } else {
      console.log(
        style.note(
          `${stackName}: all ${alreadyPresent.length} selected rule(s) already present — config unchanged`
        )
      );
    }
  }
  return { wrote: added.length > 0, refused: false, added: added.length, path };
}

export interface PlanDisplayOptions {
  verbose?: boolean;
  unrecordedGuidance?: boolean;
}

export function formatPlan(
  stackName: string,
  region: string,
  plan: RevertPlan,
  opts: PlanDisplayOptions = {}
): string[] {
  const lines: string[] = [`\n=== revert: ${stackName} (${region}) ===`];
  if (opts.unrecordedGuidance) {
    lines.push(
      `\nnote: ${stackName} has unrecorded value(s) — never recorded, so there is no recorded state to restore.`,
      '      If the live values are RIGHT, record them (they leave the report);',
      '      if they should be REMOVED, re-run revert with --remove-unrecorded.'
    );
  }
  const planByResource = new Map<
    string,
    { displayId: string; resourceType: string; humans: string[] }
  >();
  for (const item of plan.items) {
    const g = planByResource.get(item.logicalId);
    const humans = item.ops
      .filter((op) => !isContractOp(op) || op.listed === true)
      .map((op) => op.human);
    if (g) g.humans.push(...humans);
    else
      planByResource.set(item.logicalId, {
        displayId: item.displayId,
        resourceType: item.resourceType,
        humans,
      });
  }
  for (const g of planByResource.values()) {
    lines.push(`\n  ${g.displayId} (${g.resourceType})`);
    for (const h of g.humans) lines.push(`    - ${h}`);
  }
  if (plan.notRevertable.length > 0) {
    if (opts.verbose) {
      lines.push(`\n  NOT revertable (${plan.notRevertable.length}):`);
      for (const n of plan.notRevertable)
        lines.push(`    - ${n.displayId}.${n.path} (${n.resourceType}) — ${n.reason}`);
    } else {
      const counts = new Map<string, number>();
      for (const n of plan.notRevertable) counts.set(n.reason, (counts.get(n.reason) ?? 0) + 1);
      const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      groups.forEach(([reason, count], i) => {
        lines.push(
          i === 0
            ? `\n  NOT revertable: ${count} (${reason})`
            : `                · ${count} (${reason})`
        );
      });
      lines.push('    (run with --verbose for the full list)');
    }
  }
  return lines;
}

export function summarizeRevertResults(
  applied: readonly {
    logicalId: string;
    displayId: string;
    ok: boolean;
    error?: string;
    hint?: string;
  }[]
): { displayId: string; ok: boolean; error?: string; hint?: string }[] {
  const byResource = new Map<
    string,
    { displayId: string; ok: boolean; errors: string[]; hints: string[] }
  >();
  for (const a of applied) {
    const g = byResource.get(a.logicalId) ?? {
      displayId: a.displayId,
      ok: true,
      errors: [],
      hints: [],
    };
    if (!a.ok) {
      g.ok = false;
      if (a.error) g.errors.push(a.error);
      if (a.hint && !g.hints.includes(a.hint)) g.hints.push(a.hint);
    }
    byResource.set(a.logicalId, g);
  }
  return [...byResource.values()].map((g) =>
    g.ok
      ? { displayId: g.displayId, ok: true }
      : {
          displayId: g.displayId,
          ok: false,
          error: g.errors.join('; '),
          ...(g.hints.length > 0 && { hint: g.hints.join('; ') }),
        }
  );
}

function printPlan(
  stackName: string,
  region: string,
  plan: RevertPlan,
  opts: PlanDisplayOptions
): void {
  for (const line of formatPlan(stackName, region, plan, opts)) {
    console.log(line.startsWith('\n=== ') ? '\n' + style.header(line.slice(1)) : line);
  }
}

export interface RevertStackParams {
  stackName: string;
  region: string;
  gathered: GatherResult;
  localAssets?: LocalAssetHashes | undefined;
  baseline: BaselineFile | undefined;
  config: CdkrdConfig;
  dryRun: boolean;
  yes: boolean;
  removeUnrecorded: boolean;
  force?: boolean;
  verbose: boolean;
  interactive: boolean;
  autoSelectAll?: boolean;
  // gathered.findings must stay unfiltered, or applyBaseline synthesizes phantom restores; keys
  // match interactive-resolve keyOf.
  selectedFindingKeys?: Set<string>;
  convergeRetryDelayMs?: number;
  waitMs?: number;
  waitNow?: () => number;
  waitSleep?: (ms: number) => Promise<void>;
  json?: boolean;
}

const CONVERGE_RETRY_DELAY_MS = 3000;

export interface RevertOutcome {
  exit: number;
  aborted: boolean;
  reverted?: number;
  failed?: number;
  plannedOps?: number;
  plannedResources?: number;
  refusedReason?: string;
}

export function includeUnrecordedRemovals(
  removeUnrecorded: boolean,
  interactive: boolean,
  yes: boolean
): boolean {
  return removeUnrecorded || (interactive && !yes);
}

// Augment before the plan preview, count and confirm, so they match exactly what is sent to AWS.
export function augmentCcItemOps(
  item: RevertItem,
  schemas: Map<string, SchemaInfo>,
  liveByLogical: Map<string, Record<string, unknown>>,
  declaredByLogical: (logicalId: string) => Record<string, unknown> | undefined,
  planItems: readonly RevertItem[] = []
): RevertItem {
  if (item.kind !== 'cc') return item;
  const liveRaw = liveByLogical.get(item.logicalId);
  const tagged = tagPreservingOps(item.ops, liveRaw);
  const extra = writeOnlyReincludeOps(
    declaredByLogical(item.logicalId),
    schemas.get(item.resourceType),
    tagged,
    item.resourceType,
    liveRaw,
    sdkRevertedOverrideReadablePaths(planItems, item.logicalId, item.resourceType)
  );
  const strip = rejectedEmptyStripOps(item.resourceType, [...tagged, ...extra], liveRaw);
  const combined = [...tagged, ...extra, ...strip];
  const ops = combined.length > tagged.length ? combined : tagged;
  return { ...item, ops };
}

export function attributeOpFailure(item: RevertItem, error: string): string {
  if (item.kind === 'delete') return error;
  const paths = [...new Set(item.ops.map((o) => o.path).filter((p) => p.length > 0))];
  if (paths.length === 0) return error;
  const prefix = `[${paths.join(', ')}]`;
  return error.startsWith(prefix) ? error : `${prefix}: ${error}`;
}

export function augmentRevertPlan(
  plan: RevertPlan,
  schemas: Map<string, SchemaInfo>,
  liveByLogical: Map<string, Record<string, unknown>>,
  declaredByLogical: (logicalId: string) => Record<string, unknown> | undefined
): RevertPlan {
  return {
    ...plan,
    items: plan.items.map((item) =>
      augmentCcItemOps(item, schemas, liveByLogical, declaredByLogical, plan.items)
    ),
  };
}

export async function revertStack(p: RevertStackParams): Promise<RevertOutcome> {
  const {
    stackName,
    region,
    gathered,
    baseline,
    config,
    dryRun,
    yes,
    removeUnrecorded,
    force,
    verbose,
    interactive,
    autoSelectAll,
    selectedFindingKeys,
    waitMs,
    waitNow,
    waitSleep,
  } = p;
  const out = p.json ? () => {} : console.log;
  let worst = 0;
  // Without a prompt (--yes or non-TTY), removing undeclared values requires --remove-unrecorded;
  // interactively, the unselected REMOVE rows are the consent.
  const includeRemovals = includeUnrecordedRemovals(removeUnrecorded, interactive, yes);
  const baselineOpts = revertBaselineOpts(gathered.desired);
  const reconciled = applyIgnores(
    applyBaseline(gathered.findings, baseline, { ...baselineOpts, warn: console.error }),
    { stackName, accountId: gathered.desired.accountId, region },
    config
  );
  const drifted =
    selectedFindingKeys === undefined
      ? reconciled
      : reconciled.filter((f) => selectedFindingKeys.has(findingKeyOf(f)));
  const resByLogical = new Map(gathered.desired.resources.map((res) => [res.logicalId, res]));
  const declaredForLogical = (logicalId: string): Record<string, unknown> | undefined =>
    resByLogical.get(logicalId)?.declared;
  const augment = (pl: RevertPlan): RevertPlan =>
    augmentRevertPlan(pl, gathered.schemas, gathered.liveByLogical, declaredForLogical);
  let plan = buildRevertPlan(drifted, baseline, {
    removeUnrecorded: includeRemovals,
    schemas: gathered.schemas,
    siblingSgRules: buildSiblingSgRules(gathered.desired),
    stackName,
    liveByLogical: gathered.liveByLogical,
    // maskReadGapKeys needs the full reconciled findings: the picked subset never includes the
    // masked readGaps.
    maskReadGapKeys: maskReadGapKeysOf(reconciled),
    fullFindings: reconciled,
    identity: { accountId: gathered.desired.accountId, region },
    declaredForLogical,
  });

  if (plan.items.length === 0 && plan.notRevertable.length === 0) {
    out(style.clean(`${stackName} (${region}): no drift to revert.`));
    return { exit: 0, aborted: false };
  }
  if (!p.json)
    printPlan(stackName, region, augment(plan), {
      verbose,
      unrecordedGuidance: !includeRemovals && drifted.some((f) => f.unrecorded === true),
    });
  if (plan.items.length === 0) {
    const dc = driftCount(drifted);
    const uc = unrecordedCount(drifted);
    const parts = [
      ...(dc > 0 ? [`${dc} drift(s)`] : []),
      ...(uc > 0 ? [`${uc} unrecorded value(s)`] : []),
    ];
    const reason = `nothing revertable — ${parts.join(' + ')} remain.`;
    out('\n' + style.drift(reason));
    return { exit: 1, aborted: false, refusedReason: reason };
  }

  if (dryRun) {
    const augmented = augment(plan);
    const opCount = realOpCount(augmented);
    out(
      `\n(dry-run) would apply ${opCount} op(s) to ${augmented.items.length} resource(s). No changes made.`
    );
    return {
      exit: 0,
      aborted: false,
      plannedOps: opCount,
      plannedResources: augmented.items.length,
    };
  }
  if (!yes) {
    if (!interactive) {
      const reason =
        'refusing to write to AWS non-interactively — pass --yes to apply (or --dry-run to preview).';
      console.error('\n' + reason);
      return { exit: 2, aborted: false, refusedReason: reason };
    }
    if (!autoSelectAll) {
      const picked = await bulkMultiselect(
        revertSelectMessage(stackName, region),
        revertSelectOptions(plan)
      );
      if (picked === undefined) {
        out(style.note('aborted.'));
        return { exit: 0, aborted: true };
      }
      const before = plan.notRevertable.length;
      plan = filterRevertPlan(plan, new Set(picked));
      for (const n of plan.notRevertable.slice(before))
        out(style.fail(`  NOT revertable: ${n.displayId} [${n.path}] — ${n.reason}`));
      if (plan.items.length === 0) {
        out(style.note('nothing selected — aborted.'));
        return { exit: 0, aborted: true };
      }
    }
    const confirmPlan = augment(plan);
    const opCount = realOpCount(confirmPlan);
    const deleteCount = confirmPlan.items.filter((i) => i.kind === 'delete').length;
    const ok = await confirm({
      message: revertConfirmMessage(
        stackName,
        region,
        opCount,
        plan.notRevertable.length,
        deleteCount
      ),
      // A destructive AWS write must default to No.
      initialValue: false,
    });
    if (isCancel(ok) || !ok) {
      out(style.note('aborted.'));
      return { exit: 0, aborted: true };
    }
  }

  // Augment only once, here; the apply loop sends these ops verbatim.
  plan = augment(plan);

  const inProgress = await stackInProgressRefusal(stackName, region);
  if (inProgress) {
    if (force) {
      console.error('\nwarning: ' + inProgress + ' Proceeding anyway (--force).');
    } else {
      console.error('\n' + inProgress);
      return { exit: 2, aborted: false, refusedReason: inProgress };
    }
  }

  const cc = new CloudControlClient({ region, ...CLIENT_TIMEOUTS });
  // A failed `added` delete has a synthesized logicalId the re-read cannot regenerate; track it so
  // it still counts.
  const failedDeleteIds = new Set<string>();
  const failedUpdateIds = new Set<string>();
  const applied: {
    logicalId: string;
    displayId: string;
    ok: boolean;
    error?: string;
    hint?: string;
  }[] = [];
  // A shared deadlineMsOverride stops each delete retry pass from re-arming a full --wait budget.
  const clock = waitNow ?? Date.now;
  const buildRetryOpts = (displayId: string, deadlineMsOverride?: number): RetryOptions => ({
    ...(waitMs !== undefined && { deadlineMs: deadlineMsOverride ?? clock() + waitMs }),
    ...(waitNow && { now: waitNow }),
    ...(waitSleep && { sleep: waitSleep }),
    onRetry: ({ attempt, delayMs, hint }) => {
      const reason = (hint ?? 'transient error').split(' — ')[0];
      const secs = Math.max(1, Math.round(delayMs / 1000));
      out(style.note(`    ↻ ${displayId}: ${reason} — retry ${attempt} (next in ${secs}s)…`));
    },
  });
  const itemsPerLogical = new Map<string, number>();
  for (const item of plan.items)
    itemsPerLogical.set(item.logicalId, (itemsPerLogical.get(item.logicalId) ?? 0) + 1);
  const streamedLogical = new Set<string>();
  const streamResultLine = (logicalId: string): void => {
    if (streamedLogical.has(logicalId)) return;
    const forResource = applied.filter((a) => a.logicalId === logicalId);
    if (forResource.length < (itemsPerLogical.get(logicalId) ?? 0)) return;
    streamedLogical.add(logicalId);
    for (const s of summarizeRevertResults(forResource)) printRevertResultLine(s);
  };
  const printRevertResultLine = (s: {
    displayId: string;
    ok: boolean;
    error?: string;
    hint?: string;
  }): void => {
    if (s.ok) {
      out(style.ok(`  reverted: ${s.displayId}`));
    } else {
      out(style.fail(`  FAILED: ${s.displayId} — ${s.error}`));
      if (s.hint) {
        const suffix =
          waitMs === undefined ? ' (or re-run with --wait to block until it settles)' : '';
        out(style.note(`    ↳ ${s.hint}${suffix}`));
      }
    }
  };
  // Non-delete items must all be applied before the delete batch.
  const deleteItems = plan.items.filter((i) => i.kind === 'delete');
  for (const item of plan.items) {
    if (item.kind === 'delete') continue;
    let r: { ok: boolean; error?: string; hint?: string };
    if (item.kind === 'sdk') {
      const res = resByLogical.get(item.logicalId);
      r = await retryTransient(async () => {
        try {
          const writer = resolveSdkWriter(item.resourceType, item.ops);
          if (!writer) throw new Error(`no SDK writer for ${item.resourceType}`);
          const adapted = await CC_IDENTIFIER_ADAPTERS[item.resourceType]?.(
            item.physicalId,
            res?.declared ?? {},
            region,
            gathered.desired.accountId
          );
          const identifier = adapted ?? item.physicalId;
          await writer(
            {
              physicalId: item.physicalId,
              identifier,
              declared: res?.declared ?? {},
              region,
              accountId: gathered.desired.accountId,
              resourceType: item.resourceType,
            },
            item.ops
          );
          return { ok: true };
        } catch (e) {
          return { ok: false, error: errorText(e) };
        }
      }, buildRetryOpts(item.displayId));
    } else {
      const res = resByLogical.get(item.logicalId);
      const adapted = await CC_IDENTIFIER_ADAPTERS[item.resourceType]?.(
        item.physicalId,
        res?.declared ?? {},
        region,
        gathered.desired.accountId
      );
      const identifier = adapted ?? item.physicalId;
      r = await applyRevertItem(cc, item, identifier, buildRetryOpts(item.displayId));
    }
    applied.push({
      logicalId: item.logicalId,
      displayId: item.displayId,
      ok: r.ok,
      ...(r.error !== undefined && { error: attributeOpFailure(item, r.error) }),
      ...(r.hint !== undefined && { hint: r.hint }),
    });
    if (!r.ok) worst = Math.max(worst, 2);
    if (!r.ok) failedUpdateIds.add(item.logicalId);
    streamResultLine(item.logicalId);
  }
  const deleteDeadlineMs = waitMs !== undefined ? clock() + waitMs : undefined;
  const deleteOutcomes = await applyRevertDeletes(deleteItems, (item) => {
    // An `added` logicalId is `${parentLogicalId}/${ccIdentifier}`.
    const sdkDeleter = SDK_DELETERS[item.resourceType];
    if (sdkDeleter) {
      const parentLogicalId = item.logicalId.split('/', 1)[0] ?? item.logicalId;
      const parentPhysicalId = resByLogical.get(parentLogicalId)?.physicalId;
      return applyRevertDeleteSdk(
        () => sdkDeleter({ physicalId: item.physicalId, parentPhysicalId, region }),
        buildRetryOpts(item.displayId, deleteDeadlineMs)
      );
    }
    return applyRevertDelete(
      cc,
      item,
      item.physicalId,
      buildRetryOpts(item.displayId, deleteDeadlineMs)
    );
  });
  for (const { item, result: r } of deleteOutcomes) {
    if (!r.ok) failedDeleteIds.add(item.logicalId);
    applied.push({
      logicalId: item.logicalId,
      displayId: item.displayId,
      ok: r.ok,
      ...(r.error !== undefined && { error: r.error }),
      ...(r.hint !== undefined && { hint: r.hint }),
    });
    if (!r.ok) worst = Math.max(worst, 2);
    streamResultLine(item.logicalId);
  }
  const summarized = summarizeRevertResults(applied);
  const revertedCount = summarized.filter((s) => s.ok).length;
  const failedCount = summarized.filter((s) => !s.ok).length;
  for (const item of plan.items) {
    if (streamedLogical.has(item.logicalId)) continue;
    streamResultLine(item.logicalId);
  }

  const touched = new Set(plan.items.map((i) => i.logicalId));
  out('\n' + style.note(`verifying convergence (re-reading ${touched.size} resource(s))...`));
  const reconcile = (findings: Finding[]): Finding[] =>
    applyIgnores(
      applyBaseline(findings, baseline, baselineOpts),
      { stackName, accountId: gathered.desired.accountId, region },
      config
    );
  const readdFailedDeletes = (findings: Finding[]): Finding[] =>
    failedDeleteIds.size === 0
      ? findings
      : [...findings, ...gathered.findings.filter((f) => failedDeleteIds.has(f.logicalId))];
  const regather = async (): Promise<Finding[]> =>
    annotateDeployedSourceHashes(
      await regatherTouched(gathered, touched, region),
      baseline,
      gathered.desired.resources,
      region,
      { localAssets: p.localAssets }
    );
  let post = readdFailedDeletes(reconcile(await regather()));
  if (driftCount(post.filter((f) => touched.has(f.logicalId))) > 0) {
    await sleep(p.convergeRetryDelayMs ?? CONVERGE_RETRY_DELAY_MS);
    post = readdFailedDeletes(reconcile(await regather()));
  }
  const remainingDrift = post.filter(isDrift);
  const remaining = remainingDrift.length;
  // A remove the provider silently ignores reports success; compare values, since AWS may
  // re-materialize a default.
  const okIds = new Set(applied.filter((a) => a.ok).map((a) => a.logicalId));
  const preActual = new Map<string, unknown>();
  for (const f of gathered.findings) preActual.set(`${f.logicalId}\0${f.path}`, f.actual);
  const noOpRemovals: { displayId: string; path: string; kind: 'remove' | 'add' }[] = [];
  for (const item of plan.items) {
    if (item.kind === 'delete' || !okIds.has(item.logicalId)) continue;
    for (const op of item.ops) {
      if (op.op !== 'remove' && op.op !== 'add') continue;
      if (op.contract) continue;
      const dotted = op.path.replace(/^\//, '').replace(/\//g, '.');
      const key = `${item.logicalId}\0${dotted}`;
      if (!preActual.has(key)) continue;
      const pre = preActual.get(key);
      // A readGap re-read has no live value, so it proves nothing about persistence.
      const post0 = post.find(
        (f) =>
          f.logicalId === item.logicalId && f.path === dotted && !isDrift(f) && f.tier !== 'readGap'
      );
      const persisted = post0 !== undefined && deepEqual(post0.actual, pre);
      const ignoredWrite =
        op.op === 'remove' ? persisted : persisted && !deepEqual(post0.actual, op.value);
      if (ignoredWrite) noOpRemovals.push({ displayId: item.displayId, path: dotted, kind: op.op });
    }
  }
  // A failed re-read or failed op is unconfirmed: never report it as CLEAN.
  const unverified = post.filter((f) => touched.has(f.logicalId) && f.tier === 'skipped').length;
  const unconfirmed = unverified + failedDeleteIds.size + failedUpdateIds.size;
  const converged = remaining === 0 && unconfirmed === 0 && noOpRemovals.length === 0;
  for (const n of noOpRemovals)
    out(
      style.fail(
        n.kind === 'remove'
          ? `  NOT reverted: ${n.displayId}.${n.path} — removal was a no-op (the provider ignored the omitted property; it needs an explicit default write — see #597 / REVERT_SET_DEFAULT_PATHS)`
          : `  NOT reverted: ${n.displayId}.${n.path} — the default-value write was a no-op (the provider accepted but ignored it; the out-of-band value persists — see #763 / REVERT_SET_DEFAULT_PATHS)`
      )
    );
  const notConverged = unconfirmed + noOpRemovals.length;
  out(
    converged
      ? style.clean(`${stackName}: CLEAN after revert.`)
      : remaining > 0
        ? style.drift(`${stackName}: ${remaining} drift(s) remain.`)
        : style.drift(
            `${stackName}: revert applied, but ${notConverged} value(s) could not be confirmed converged (see above).`
          )
  );
  const unrecordedLeft = unrecordedCount(post);
  if (unrecordedLeft > 0)
    out(
      style.note(
        `  (${unrecordedLeft} unrecorded value(s) still await a baseline — run cdkrd record)`
      )
    );
  if (unverified > 0)
    out(
      style.note(
        `  (${unverified} resource(s) could not be re-read to verify — re-run cdkrd check to confirm)`
      )
    );
  for (const line of formatSurvivingDrift(remainingDrift, stackName)) out(line);
  if (remaining > 0 || unverified > 0 || noOpRemovals.length > 0) worst = Math.max(worst, 1);
  return { exit: worst, aborted: false, reverted: revertedCount, failed: failedCount };
}

export function resolveInteractiveRevertExit(currentCode: number, outcome: RevertOutcome): number {
  return outcome.aborted ? currentCode : outcome.exit;
}

export interface Actions {
  record: boolean;
  ignore: boolean;
  revert: boolean;
}

export function availableActions(
  findings: Finding[],
  baseline: BaselineFile | undefined,
  schemas: Map<string, SchemaInfo>,
  removeUnrecorded: boolean,
  context: {
    declaredForLogical?: (logicalId: string) => Record<string, unknown> | undefined;
    liveByLogical?: Map<string, Record<string, unknown>>;
    identity?: { accountId: string; region: string };
  } = {}
): Actions {
  const recordable = findings.some((f) => f.tier === 'undeclared' || f.tier === 'added');
  const record = recordable || baseline === undefined;
  const ignore = findings.some(
    (f) => f.tier === 'declared' || f.tier === 'undeclared' || f.tier === 'added'
  );
  const plan = buildRevertPlan(findings, baseline, { removeUnrecorded, schemas, ...context });
  return { record, ignore, revert: plan.items.length > 0 };
}
