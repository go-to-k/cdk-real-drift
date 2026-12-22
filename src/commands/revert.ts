import { isStackNotDeployed, StackNotCheckableError } from '../aws-errors.js';
import {
  type BaselineFile,
  checkBaselineAccount,
  loadBaseline,
} from '../baseline/baseline-file.js';
import { annotateDeployedSourceHashes } from '../read/deployed-source-hash.js';
import { isInteractive, parseCommonArgs } from '../cli-args.js';
import { enterRoleScope, stackRoleScope } from '../read/assume-role.js';
import { loadConfig } from '../config/config-file.js';
import { createAccountGate } from './account-gate.js';
import { gatherFindings } from './gather.js';
import { gatherWithProgress, progressLabel } from './progress.js';
import { resolveStacks } from './resolve-stacks.js';
import { revertStack, warnStackStatus } from './stack-actions.js';
import { emitJsonArray, type RevertJson, stackLabel } from './verb-json.js';

export async function runRevert(args: string[]): Promise<number> {
  const a = parseCommonArgs(args, 'revert');
  if (a.profile) process.env.AWS_PROFILE = a.profile;
  const dryRun = args.includes('--dry-run');

  let config;
  try {
    config = await loadConfig();
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    if (a.json) emitJsonArray([]);
    return 2;
  }

  let stacks;
  try {
    stacks = await resolveStacks(a);
  } catch (e) {
    console.error(`error: ${(e as Error).message}`);
    if (a.json) emitJsonArray([]);
    return 2;
  }
  if (stacks.length === 0) {
    console.error('note: the CDK app defines no stacks — nothing to revert');
    if (a.json) emitJsonArray([]);
    return 0;
  }

  const jsonReports: RevertJson[] = [];
  let worst = 0;
  const showProgress = !a.json && isInteractive();
  // A mismatch is an error (exit 2) for revert, not a skip: the user asked to mutate this stack.
  const accountGate = createAccountGate('revert');
  for (const [
    idx,
    { stackName, region, account, template, localAssetHashes },
  ] of stacks.entries()) {
    if (!region) {
      const msg =
        'no region — set env on the stack, pass --region, or set a region for the AWS profile';
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json)
        jsonReports.push({
          stack: stackName,
          reverted: 0,
          failed: 0,
          aborted: false,
          exit: 2,
          error: msg,
        });
      worst = Math.max(worst, 2);
      continue;
    }
    try {
      // The role scope persists until the next stack's: an AWS call above this line or after the
      // loop uses the previous stack's role.
      enterRoleScope(await stackRoleScope(a.assumeRole, { account, region }, 'revert'));
      const mismatch = await accountGate.preRead(account, region);
      if (mismatch.skip) {
        console.error(`error: ${stackName}: ${mismatch.message}`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            reverted: 0,
            failed: 0,
            aborted: false,
            exit: 2,
            error: mismatch.message,
          });
        worst = Math.max(worst, 2);
        continue;
      }
      // The synth template recovers `?`-masked non-ASCII literals, so revert never writes a mask
      // to AWS.
      let gathered = await gatherWithProgress(
        showProgress,
        progressLabel(idx, stacks.length, stackName, region),
        () => gatherFindings(stackName, region, undefined, template)
      );
      const readMismatch = accountGate.postRead(account, gathered.desired.accountId);
      if (readMismatch.skip) {
        console.error(`error: ${stackName}: ${readMismatch.message}`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            reverted: 0,
            failed: 0,
            aborted: false,
            exit: 2,
            error: readMismatch.message,
          });
        worst = Math.max(worst, 2);
        continue;
      }
      const baseline: BaselineFile | undefined = await loadBaseline(
        stackName,
        gathered.desired.accountId,
        region
      );
      if (baseline) checkBaselineAccount(baseline, gathered.desired.accountId, stackName);
      gathered = {
        ...gathered,
        findings: await annotateDeployedSourceHashes(
          gathered.findings,
          baseline,
          gathered.desired.resources,
          region,
          { localAssets: localAssetHashes }
        ),
      };
      warnStackStatus(stackName, gathered.desired.stackStatusWarning);
      const outcome = await revertStack({
        localAssets: localAssetHashes,
        stackName,
        region,
        gathered,
        baseline,
        config,
        dryRun,
        yes: a.yes,
        removeUnrecorded: a.removeUnrecorded,
        force: a.force,
        verbose: a.verbose,
        interactive: a.json ? false : isInteractive(),
        ...(a.waitMs !== undefined && { waitMs: a.waitMs }),
        json: a.json,
      });
      worst = Math.max(worst, outcome.exit);
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          reverted: outcome.reverted ?? 0,
          failed: outcome.failed ?? 0,
          aborted: outcome.aborted,
          exit: outcome.exit,
          ...(outcome.plannedOps !== undefined && { plannedOps: outcome.plannedOps }),
          ...(outcome.plannedResources !== undefined && {
            plannedResources: outcome.plannedResources,
          }),
          ...(outcome.refusedReason !== undefined && { refusedReason: outcome.refusedReason }),
        });
    } catch (e) {
      if (isStackNotDeployed(e)) {
        console.error(`note: ${stackName}: not deployed — skipped`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            reverted: 0,
            failed: 0,
            aborted: false,
            exit: 0,
            error: 'not deployed — skipped',
          });
        continue;
      }
      if (e instanceof StackNotCheckableError) {
        console.error(`note: ${stackName}: ${e.message} — skipped`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            reverted: 0,
            failed: 0,
            aborted: false,
            exit: 0,
            error: `${e.message} — skipped`,
          });
        continue;
      }
      const msg = (e as Error).message;
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          reverted: 0,
          failed: 0,
          aborted: false,
          exit: 2,
          error: msg,
        });
      worst = Math.max(worst, 2);
    }
  }
  if (a.json) emitJsonArray(jsonReports);
  return worst;
}
