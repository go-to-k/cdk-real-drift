import { isStackNotDeployed, StackNotCheckableError } from '../aws-errors.js';
import { isInteractive, parseCommonArgs } from '../cli-args.js';
import { enterRoleScope, stackRoleScope } from '../read/assume-role.js';
import { applyIgnores, loadConfig } from '../config/config-file.js';
import { createAccountGate } from './account-gate.js';
import { resolveStacks } from './resolve-stacks.js';
import { gatherFindings } from './gather.js';
import { gatherWithProgress, progressLabel } from './progress.js';
import { recordStack, warnStackStatus } from './stack-actions.js';
import { emitJsonArray, type RecordJson, stackLabel } from './verb-json.js';

export async function runRecord(args: string[]): Promise<number> {
  const a = parseCommonArgs(args, 'record');
  if (a.profile) process.env.AWS_PROFILE = a.profile;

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
    console.error('note: the CDK app defines no stacks — nothing to record');
    if (a.json) emitJsonArray([]);
    return 0;
  }

  const jsonReports: RecordJson[] = [];
  let worst = 0;
  let wroteAny = false;
  const showProgress = !a.json && isInteractive();
  const accountGate = createAccountGate('record');
  for (const [
    idx,
    { stackName, region, account, template, localAssetHashes },
  ] of stacks.entries()) {
    if (!region) {
      const msg =
        'no region — set env on the stack, pass --region, or set a region for the AWS profile';
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json) jsonReports.push({ stack: stackName, recorded: 0, wrote: false, error: msg });
      worst = Math.max(worst, 2);
      continue;
    }
    try {
      // The role scope persists until the next stack's: an AWS call above this line or after the
      // loop uses the previous stack's role.
      enterRoleScope(await stackRoleScope(a.assumeRole, { account, region }, 'record'));
      const mismatch = await accountGate.preRead(account, region);
      if (mismatch.skip) {
        console.error(`note: ${stackName}: ${mismatch.message}`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            recorded: 0,
            wrote: false,
            error: mismatch.message,
          });
        continue;
      }
      // The synth template recovers non-ASCII literals that GetTemplate masks as `?`.
      const { desired, findings } = await gatherWithProgress(
        showProgress,
        progressLabel(idx, stacks.length, stackName, region),
        () => gatherFindings(stackName, region, undefined, template)
      );
      const readMismatch = accountGate.postRead(account, desired.accountId);
      if (readMismatch.skip) {
        console.error(`note: ${stackName}: ${readMismatch.message}`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            recorded: 0,
            wrote: false,
            error: readMismatch.message,
          });
        continue;
      }
      warnStackStatus(stackName, desired.stackStatusWarning);
      const result = await recordStack({
        localAssets: localAssetHashes,
        stackName,
        region,
        desired,
        findings: applyIgnores(
          findings,
          { stackName, accountId: desired.accountId, region },
          config
        ),
        yes: a.yes,
        interactive: a.json ? false : isInteractive(),
        expandNested: a.verbose,
        json: a.json,
      });
      if (result.refused) worst = Math.max(worst, 2);
      if (result.wrote) wroteAny = true;
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          recorded: result.count ?? 0,
          wrote: result.wrote,
          ...(result.refused && { refused: true }),
          ...(result.path !== undefined && { baselinePath: result.path }),
        });
    } catch (e) {
      if (isStackNotDeployed(e)) {
        console.error(`note: ${stackName}: not deployed yet — nothing to record`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            recorded: 0,
            wrote: false,
            error: 'not deployed yet — nothing to record',
          });
        continue;
      }
      if (e instanceof StackNotCheckableError) {
        console.error(`note: ${stackName}: ${e.message} — nothing to record`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            recorded: 0,
            wrote: false,
            error: `${e.message} — nothing to record`,
          });
        continue;
      }
      const msg = (e as Error).message;
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          recorded: 0,
          wrote: false,
          error: msg,
        });
      worst = Math.max(worst, 2);
    }
  }
  if (a.json) {
    emitJsonArray(jsonReports);
    return worst;
  }
  if (wroteAny)
    console.log('commit the baseline file(s) so drift is detected against them going forward.');
  return worst;
}
