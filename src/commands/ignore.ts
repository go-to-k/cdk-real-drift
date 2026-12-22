import { isStackNotDeployed, StackNotCheckableError } from '../aws-errors.js';
import {
  applyBaseline,
  type ApplyBaselineOptions,
  checkBaselineAccount,
  constructPathsByLogical,
  declaredKeysByLogical,
  loadBaseline,
  physicalIdsByLogical,
} from '../baseline/baseline-file.js';
import { annotateDeployedSourceHashes } from '../read/deployed-source-hash.js';
import type { Desired } from '../desired/template-adapter.js';
import { isInteractive, parseCommonArgs } from '../cli-args.js';
import { enterRoleScope, stackRoleScope } from '../read/assume-role.js';
import { applyIgnores, loadConfig } from '../config/config-file.js';
import { createAccountGate } from './account-gate.js';
import { resolveStacks } from './resolve-stacks.js';
import { gatherFindings } from './gather.js';
import { gatherWithProgress, progressLabel } from './progress.js';
import { ignoreStack, warnStackStatus } from './stack-actions.js';
import { emitJsonArray, type IgnoreJson, stackLabel } from './verb-json.js';

export function ignoreApplyBaselineOpts(
  desired: Pick<Desired, 'resources' | 'schemaPropertiesByType' | 'schemaPropertyPathsByType'>
): ApplyBaselineOptions {
  return {
    currentSchemaProperties: desired.schemaPropertiesByType,
    currentSchemaPropertyPaths: desired.schemaPropertyPathsByType,
    declaredByLogical: declaredKeysByLogical(desired.resources),
    constructPathByLogical: constructPathsByLogical(desired.resources),
    physicalIdByLogical: physicalIdsByLogical(desired.resources),
    allLogicalIds: desired.resources.map((r) => r.logicalId),
    warn: console.error,
  };
}

export async function runIgnore(args: string[]): Promise<number> {
  const a = parseCommonArgs(args, 'ignore');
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
    console.error('note: the CDK app defines no stacks — nothing to ignore');
    if (a.json) emitJsonArray([]);
    return 0;
  }

  const jsonReports: IgnoreJson[] = [];
  let worst = 0;
  let wroteAny = false;
  const showProgress = !a.json && isInteractive();
  const accountGate = createAccountGate('ignore');
  for (const [
    idx,
    { stackName, region, account, template, localAssetHashes },
  ] of stacks.entries()) {
    if (!region) {
      const msg =
        'no region — set env on the stack, pass --region, or set a region for the AWS profile';
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json) jsonReports.push({ stack: stackName, added: 0, wrote: false, error: msg });
      worst = Math.max(worst, 2);
      continue;
    }
    try {
      // The role scope persists until the next stack: any AWS call above this line or after the
      // loop uses the previous role.
      enterRoleScope(await stackRoleScope(a.assumeRole, { account, region }, 'ignore'));
      const mismatch = await accountGate.preRead(account, region);
      if (mismatch.skip) {
        console.error(`note: ${stackName}: ${mismatch.message}`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            added: 0,
            wrote: false,
            error: mismatch.message,
          });
        continue;
      }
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
            added: 0,
            wrote: false,
            error: readMismatch.message,
          });
        continue;
      }
      warnStackStatus(stackName, desired.stackStatusWarning);
      const baseline = await loadBaseline(stackName, desired.accountId, region);
      if (baseline) checkBaselineAccount(baseline, desired.accountId, stackName);
      const verified = await annotateDeployedSourceHashes(
        findings,
        baseline,
        desired.resources,
        region,
        {
          localAssets: localAssetHashes,
        }
      );
      const reconciled = applyIgnores(
        applyBaseline(verified, baseline, ignoreApplyBaselineOpts(desired)),
        { stackName, accountId: desired.accountId, region },
        config
      );
      const result = await ignoreStack({
        stackName,
        findings: reconciled,
        yes: a.yes,
        interactive: a.json ? false : isInteractive(),
        accountId: desired.accountId,
        region,
        json: a.json,
      });
      if (result.wrote) wroteAny = true;
      if (result.refused) worst = Math.max(worst, 2);
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          added: result.added,
          wrote: result.wrote,
          ...(result.refused && { refused: true }),
          ...(result.path !== undefined && { config: result.path }),
        });
    } catch (e) {
      if (isStackNotDeployed(e)) {
        console.error(`note: ${stackName}: not deployed yet — nothing to ignore`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            added: 0,
            wrote: false,
            error: 'not deployed yet — nothing to ignore',
          });
        continue;
      }
      if (e instanceof StackNotCheckableError) {
        console.error(`note: ${stackName}: ${e.message} — nothing to ignore`);
        if (a.json)
          jsonReports.push({
            stack: stackLabel(stackName, region),
            added: 0,
            wrote: false,
            error: `${e.message} — nothing to ignore`,
          });
        continue;
      }
      const msg = (e as Error).message;
      console.error(`error: ${stackName}: ${msg}`);
      if (a.json)
        jsonReports.push({
          stack: stackLabel(stackName, region),
          added: 0,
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
    console.log('commit .cdkrd/ignore.yaml so the ignore rules apply for everyone going forward.');
  return worst;
}
