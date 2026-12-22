import { isCancel, select } from '@clack/prompts';
import {
  applyBaseline,
  type ApplyBaselineOptions,
  type BaselineFile,
  buildRecorded,
  constructPathsByLogical,
  declaredKeysByLogical,
  loadBaseline,
  physicalIdsByLogical,
  recordedKey,
} from '../baseline/baseline-file.js';
import { applyIgnores, type CdkrdConfig, loadConfig } from '../config/config-file.js';
import { withinStackPath } from '../construct-path.js';
import type { Desired } from '../desired/template-adapter.js';
import type { LocalAssetHashes } from '../synth/local-assets.js';
import type { Finding, SchemaInfo } from '../types.js';
import {
  actionPicker,
  applicableActions,
  groupByAction,
  summarizeChoices,
} from './action-picker.js';
import {
  type Actions,
  availableActions,
  ignoreStack,
  includeUnrecordedRemovals,
  recordStack,
  revertStack,
  stackLabel,
} from './stack-actions.js';

export interface ResolveParams {
  stackName: string;
  region: string;
  desired: Desired;
  localAssets?: LocalAssetHashes | undefined;
  findings: Finding[];
  reconciled: Finding[];
  baseline: BaselineFile | undefined;
  schemas: Map<string, SchemaInfo>;
  liveByLogical: Map<string, Record<string, unknown>>;
  config: CdkrdConfig;
  code: number;
  yes: boolean;
  removeUnrecorded: boolean;
  verbose: boolean;
  positionPrefix?: string;
}

export function postRecordNote(remainingUndeclared: number, remainingDeclared: number): string {
  if (remainingDeclared > 0) {
    const alsoUndeclared =
      remainingUndeclared > 0
        ? ` ${remainingUndeclared} unrecorded value(s) also stay reported.`
        : '';
    return `record succeeded, but ${remainingDeclared} declared/deleted/added drift(s) remain un-addressed (fix the code, or revert / ignore them).${alsoUndeclared}`;
  }
  if (remainingUndeclared > 0)
    return `record succeeded — ${remainingUndeclared} unrecorded value(s) stay reported from the next check on.`;
  return 'stack is now CLEAN.';
}

// Must include attributeKey (bag findings share logicalId+path) or reverting one also reverts
// skipped ones; mirrors revertOpKey.
export const keyOf = (f: Finding): string =>
  `${f.logicalId}::${f.path}${f.attributeKey !== undefined ? `[${f.attributeKey}]` : ''}`;

const tierTag = (f: Finding): string =>
  f.tier === 'declared'
    ? 'CFn-declared'
    : f.tier === 'added'
      ? `added resource · live-only${f.unrecorded ? ' · unrecorded' : ''}`
      : `CFn-undeclared · live-only${f.unrecorded ? ' · unrecorded' : ''}${f.newSchemaProperty ? ' · new schema property (recorded with any record)' : ''}`;

export const pickerLabel = (f: Finding, stackName = ''): string => {
  const id = f.constructPath ? withinStackPath(f.constructPath, stackName) : f.logicalId;
  return `${id}${f.path ? `.${f.path}` : ''}${
    f.attributeKey !== undefined ? `[${f.attributeKey}]` : ''
  }  (${tierTag(f)})`;
};

export const isFoldedFinding = (f: Finding, verbose: boolean): boolean =>
  !verbose && f.unrecorded === true && f.nested === true && !f.freeFormKey;

export function buildScopeOptions(
  shownCount: number,
  foldedCount: number
): { value: string; label: string }[] {
  return [
    { value: 'shown', label: `Just the ${shownCount} shown in the report` },
    {
      value: 'all',
      label: `Also the ${foldedCount} folded undeclared value(s) (${shownCount + foldedCount} total)`,
    },
  ];
}

export function scopeMessage(stackName: string, region: string, foldedCount: number): string {
  return `${stackLabel(stackName, region)}: the report folded ${foldedCount} undeclared value(s) — which to decide on?`;
}

export function perFindingActionMessage(stackName: string, region: string): string {
  return `${stackLabel(stackName, region)}: assign an action to each finding`;
}

async function chooseScope(
  stackName: string,
  region: string,
  shownCount: number,
  foldedCount: number,
  yes: boolean
): Promise<'shown' | 'all' | null> {
  if (yes || foldedCount === 0 || shownCount === 0) return 'all';
  const choice = await select({
    message: scopeMessage(stackName, region, foldedCount),
    options: buildScopeOptions(shownCount, foldedCount),
    initialValue: 'shown',
  });
  if (isCancel(choice)) return null;
  return choice as 'shown' | 'all';
}

export const baselineOpts = (p: Pick<ResolveParams, 'desired'>): ApplyBaselineOptions => ({
  declaredByLogical: declaredKeysByLogical(p.desired.resources),
  constructPathByLogical: constructPathsByLogical(p.desired.resources),
  physicalIdByLogical: physicalIdsByLogical(p.desired.resources),
  allLogicalIds: p.desired.resources.map((r) => r.logicalId),
  currentSchemaProperties: p.desired.schemaPropertiesByType,
  currentSchemaPropertyPaths: p.desired.schemaPropertyPathsByType,
});

async function recomputeExit(p: ResolveParams, resolvedKeys: Set<string>): Promise<number> {
  const nb = await loadBaseline(p.stackName, p.desired.accountId, p.region);
  const nc = await loadConfig();
  const reEval = applyIgnores(
    applyBaseline(p.findings, nb, baselineOpts(p)),
    { stackName: p.stackName, accountId: p.desired.accountId, region: p.region },
    nc
  );
  const remainingDeclared = reEval.filter(
    (f) =>
      (f.tier === 'declared' || f.tier === 'deleted' || (f.tier === 'added' && !f.unrecorded)) &&
      !resolvedKeys.has(keyOf(f))
  ).length;
  return remainingDeclared > 0 ? 1 : 0;
}

/** awsMutated ends the menu: the loop never re-gathers, so findings are stale after a write. */
interface SubResult {
  exit: number;
  awsMutated: boolean;
}

export type RecordLabelKind = 'snapshot' | 'establish' | 'establish-drift' | 'establish-deleted';

function recordOptionLabel(kind: RecordLabelKind): string {
  switch (kind) {
    case 'establish':
      return 'Record current state as the .cdkrd baseline (marks this stack reviewed)';
    case 'establish-drift':
      return 'Record current state as the .cdkrd baseline (start watching undeclared now — the declared drift stays reported; revert/ignore it separately)';
    case 'establish-deleted':
      return 'Record current state as the .cdkrd baseline (start watching undeclared now — the deleted-resource drift stays reported; re-deploy to restore it)';
    default:
      return 'Record undeclared (live-only) — snapshot into the .cdkrd baseline (keeps watching)';
  }
}

/** Keep Nothing first: it is the default cursor, so Enter never writes. */
export function buildResolveOptions(
  actions: Actions,
  decidableCount: number,
  recordLabel: RecordLabelKind = 'snapshot'
): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [
    { value: 'nothing', label: 'Nothing (decide later)' },
  ];
  if (actions.record) options.push({ value: 'record-all', label: recordOptionLabel(recordLabel) });
  if (actions.revert)
    options.push({ value: 'revert-all', label: 'Revert — write the desired values back to AWS' });
  if (actions.ignore)
    options.push({
      value: 'ignore-all',
      label: 'Ignore — stop reporting it (writes .cdkrd/ignore.yaml)',
    });
  if (decidableCount > 1)
    options.push({
      value: 'per-finding',
      label: 'Decide per finding — assign a different action to each',
    });
  return options;
}

export function resolveMenuMessage(
  stackName: string,
  region: string,
  code: number,
  establishOnly = false,
  prefix = '',
  unrecordedReason: UnrecordedMenuReason = 'no-baseline'
): string {
  const label = stackLabel(stackName, region);
  if (establishOnly)
    return `${prefix}${label}: no .cdkrd baseline yet — record the current state as your baseline?`;
  if (code === 1) return `${prefix}${label}: drift found — what do you want to do?`;
  const why =
    unrecordedReason === 'new-schema'
      ? 'properties AWS added to the resource schema, not yet recorded'
      : unrecordedReason === 'not-in-baseline'
        ? 'live-only, not in your baseline'
        : 'live-only, no baseline yet';
  return `${prefix}${label}: potential drift found (${why}) — what do you want to do?`;
}

export type UnrecordedMenuReason = 'no-baseline' | 'not-in-baseline' | 'new-schema';

export function unrecordedMenuReason(
  baseline: unknown,
  findings: readonly Finding[]
): UnrecordedMenuReason {
  if (baseline === undefined) return 'no-baseline';
  const unrecorded = findings.filter((f) => f.unrecorded === true);
  return unrecorded.length > 0 && unrecorded.every((f) => f.newSchemaProperty === true)
    ? 'new-schema'
    : 'not-in-baseline';
}

export async function resolveInteractively(p: ResolveParams): Promise<number> {
  const opts = baselineOpts(p);
  const includeRemovals = includeUnrecordedRemovals(p.removeUnrecorded, true, p.yes);
  let reconciled = p.reconciled;
  let baseline = p.baseline;
  let config = p.config;
  let code = p.code;

  while (true) {
    const actions = availableActions(reconciled, baseline, p.schemas, includeRemovals, {
      declaredForLogical: (id) => p.desired.resources.find((r) => r.logicalId === id)?.declared,
      liveByLogical: p.liveByLogical,
      identity: { accountId: p.desired.accountId, region: p.region },
    });
    if (!actions.record && !actions.ignore && !actions.revert) return code;
    const decidable = reconciled.filter((f) => applicableActions(f).length > 0);
    const establishOnly = baseline === undefined && decidable.length === 0;
    const recordable = reconciled.some((f) => f.tier === 'undeclared' || f.tier === 'added');
    const declaredDrift = reconciled.some((f) => f.tier === 'declared');
    const deletedDrift = reconciled.some((f) => f.tier === 'deleted');
    const recordLabel: RecordLabelKind = recordable
      ? 'snapshot'
      : declaredDrift
        ? 'establish-drift'
        : deletedDrift
          ? 'establish-deleted'
          : 'establish';
    const options = buildResolveOptions(actions, decidable.length, recordLabel);

    const choice = await select({
      message: resolveMenuMessage(
        p.stackName,
        p.region,
        code,
        establishOnly,
        p.positionPrefix ?? '',
        unrecordedMenuReason(baseline, reconciled)
      ),
      options,
      initialValue: 'nothing',
    });
    if (isCancel(choice) || choice === 'nothing') return code;

    const cur: ResolveParams = { ...p, reconciled, baseline, config, code };
    let result: SubResult | null;
    if (choice === 'record-all') result = await recordAll(cur);
    else if (choice === 'ignore-all') result = await ignoreAll(cur);
    else if (choice === 'revert-all') result = await revertAll(cur);
    else if (choice === 'per-finding') result = await perFinding(cur, decidable);
    else result = { exit: code, awsMutated: false };

    if (result === null) continue;
    code = result.exit;
    if (result.awsMutated) return code;
    baseline = await loadBaseline(p.stackName, p.desired.accountId, p.region);
    config = await loadConfig();
    reconciled = applyIgnores(
      applyBaseline(p.findings, baseline, opts),
      { stackName: p.stackName, accountId: p.desired.accountId, region: p.region },
      config
    );
  }
}

async function recordAll(p: ResolveParams): Promise<SubResult | null> {
  const result = await recordStack({
    localAssets: p.localAssets,
    stackName: p.stackName,
    region: p.region,
    desired: p.desired,
    findings: applyIgnores(
      p.findings,
      { stackName: p.stackName, accountId: p.desired.accountId, region: p.region },
      p.config
    ),
    yes: p.yes,
    interactive: true,
    expandNested: p.verbose,
  });
  if (!result.wrote) return null;
  const nb = await loadBaseline(p.stackName, p.desired.accountId, p.region);
  const reEval = applyIgnores(
    applyBaseline(p.findings, nb, baselineOpts(p)),
    { stackName: p.stackName, accountId: p.desired.accountId, region: p.region },
    p.config
  );
  const remainingDeclared = reEval.filter(
    (f) => f.tier === 'declared' || f.tier === 'deleted' || (f.tier === 'added' && !f.unrecorded)
  ).length;
  const remainingUndeclared = reEval.filter(
    (f) => f.tier === 'undeclared' || (f.tier === 'added' && f.unrecorded)
  ).length;
  console.error(`note: ${p.stackName}: ${postRecordNote(remainingUndeclared, remainingDeclared)}`);
  return { exit: remainingDeclared > 0 ? 1 : 0, awsMutated: false };
}

async function ignoreAll(p: ResolveParams): Promise<SubResult | null> {
  const ignorable = p.reconciled.filter(
    (f) => f.tier === 'declared' || f.tier === 'undeclared' || f.tier === 'added'
  );
  const foldedCount = ignorable.filter((f) => isFoldedFinding(f, p.verbose)).length;
  const scope = await chooseScope(
    p.stackName,
    p.region,
    ignorable.length - foldedCount,
    foldedCount,
    p.yes
  );
  if (scope === null) return null;
  const findings =
    scope === 'all' ? ignorable : ignorable.filter((f) => !isFoldedFinding(f, p.verbose));
  const result = await ignoreStack({
    stackName: p.stackName,
    findings,
    yes: p.yes,
    interactive: true,
    accountId: p.desired.accountId,
    region: p.region,
  });
  return result.wrote ? { exit: await recomputeExit(p, new Set()), awsMutated: false } : null;
}

async function revertAll(p: ResolveParams): Promise<SubResult | null> {
  const outcome = await revertStack({
    localAssets: p.localAssets,
    stackName: p.stackName,
    region: p.region,
    gathered: {
      desired: p.desired,
      findings: p.findings,
      schemas: p.schemas,
      liveByLogical: p.liveByLogical,
    },
    baseline: p.baseline,
    config: p.config,
    dryRun: false,
    // Never inherit --yes: yes:true also skips the AWS-write confirm, and `check` must always
    // confirm.
    yes: false,
    removeUnrecorded: p.removeUnrecorded,
    verbose: p.verbose,
    interactive: true,
  });
  return outcome.aborted ? null : { exit: outcome.exit, awsMutated: true };
}

async function perFinding(p: ResolveParams, decidable: Finding[]): Promise<SubResult | null> {
  const foldedCount = decidable.filter((f) => isFoldedFinding(f, p.verbose)).length;
  const scope = await chooseScope(
    p.stackName,
    p.region,
    decidable.length - foldedCount,
    foldedCount,
    p.yes
  );
  if (scope === null) return null;
  const scoped =
    scope === 'all' ? decidable : decidable.filter((f) => !isFoldedFinding(f, p.verbose));
  const rows = scoped.map((f) => ({
    label: pickerLabel(f, p.stackName),
    applicable: applicableActions(f),
  }));
  const chosen = await actionPicker(perFindingActionMessage(p.stackName, p.region), rows);
  if (chosen === undefined) return null;
  const groups = groupByAction(scoped, chosen);
  if (groups.record.length + groups.ignore.length + groups.revert.length === 0)
    return { exit: p.code, awsMutated: false };

  // Ignore must run before record, and record needs the reloaded config, so newly ignored,
  // unrecorded values demote snapshot completeness.
  if (groups.ignore.length > 0) {
    await ignoreStack({
      stackName: p.stackName,
      findings: groups.ignore,
      yes: true,
      interactive: true,
      accountId: p.desired.accountId,
      region: p.region,
    });
  }
  if (groups.record.length > 0) {
    const preselectedKeys = new Set(buildRecorded(groups.record).map(recordedKey));
    const recordConfig = groups.ignore.length > 0 ? await loadConfig() : p.config;
    await recordStack({
      localAssets: p.localAssets,
      stackName: p.stackName,
      region: p.region,
      desired: p.desired,
      findings: applyIgnores(
        p.findings,
        { stackName: p.stackName, accountId: p.desired.accountId, region: p.region },
        recordConfig
      ),
      yes: p.yes,
      interactive: true,
      preselectedKeys,
      notAutoRecordKeys: new Set([...groups.revert, ...groups.ignore].map((f) => recordedKey(f))),
    });
  }
  let revertResolved = new Set<string>();
  let revertExit = 0;
  let revertAborted = false;
  if (groups.revert.length > 0) {
    const revertKeys = new Set(groups.revert.map(keyOf));
    const outcome = await revertStack({
      localAssets: p.localAssets,
      stackName: p.stackName,
      region: p.region,
      gathered: {
        desired: p.desired,
        // Pass unfiltered findings: filtering makes unpicked recorded entries synthesize restore
        // writes. selectedFindingKeys narrows the plan.
        findings: p.findings,
        schemas: p.schemas,
        liveByLogical: p.liveByLogical,
      },
      baseline: p.baseline,
      selectedFindingKeys: revertKeys,
      config: p.config,
      dryRun: false,
      // Never inherit --yes: the AWS-write confirm only fires when yes is false.
      yes: false,
      removeUnrecorded: p.removeUnrecorded,
      verbose: p.verbose,
      interactive: true,
      autoSelectAll: true,
    });
    revertAborted = outcome.aborted;
    if (!outcome.aborted) {
      revertResolved = revertKeys;
      revertExit = outcome.exit;
    }
  }
  const revertSummary = revertAborted
    ? summarizeChoices(chosen.map((a) => (a === 'revert' ? 'skip' : a)))
    : summarizeChoices(chosen);
  const cancelledNote = revertAborted ? ` (${groups.revert.length} revert cancelled)` : '';
  console.error(
    `note: ${p.stackName}: per-finding decisions applied (${revertSummary})${cancelledNote}.`
  );
  return {
    exit: Math.max(await recomputeExit(p, revertResolved), revertExit),
    awsMutated: groups.revert.length > 0 && !revertAborted,
  };
}
