import { validateAssumeRoleTemplate } from './read/assume-role-arn.js';
import { DEFAULT_WAIT_MS, parseDurationMs } from './revert/transient.js';

// Unknown flags must fail: a typo must never turn its value into a stack name (revert mutates
// AWS).
const VALUE_FLAGS = new Set([
  '--region',
  '--profile',
  '--assume-role',
  '--app',
  '-a',
  '-c',
  '--context',
]);
const BOOLEAN_FLAGS = new Set([
  '--json',
  '--fail',
  '--no-prompt',
  '--show-all',
  '--yes',
  '-y',
  '--pre-deploy',
  '--undeclared-only',
  '--declared-only',
  '--dry-run',
  '--remove-unrecorded',
  '--force',
  '--verbose',
  '-v',
  '--strict',
  '--all',
]);

export type Verb = 'check' | 'record' | 'ignore' | 'revert';

const CANONICAL_FLAG: Record<string, string> = {
  '-y': '--yes',
  '-v': '--verbose',
  '-a': '--app',
  '-c': '--context',
};
const canonicalFlag = (flag: string): string => CANONICAL_FLAG[flag] ?? flag;

const GLOBAL_FLAGS = [
  '--region',
  '--profile',
  '--assume-role',
  '--app',
  '--context',
  '--all',
  '--json',
  '--yes',
];

// Must match the flags each src/commands/<verb>.ts reads; a silently accepted flag can invert
// intent.
const ALLOWED_FLAGS_BY_VERB: Record<Verb, Set<string>> = {
  check: new Set([
    ...GLOBAL_FLAGS,
    '--fail',
    '--no-prompt',
    '--strict',
    '--show-all',
    '--pre-deploy',
    '--undeclared-only',
    '--declared-only',
    '--verbose',
    '--remove-unrecorded',
  ]),
  record: new Set([...GLOBAL_FLAGS, '--verbose']),
  ignore: new Set(GLOBAL_FLAGS),
  revert: new Set([
    ...GLOBAL_FLAGS,
    '--verbose',
    '--remove-unrecorded',
    '--dry-run',
    '--wait',
    '--force',
  ]),
};

export interface CommonArgs {
  stackNames: string[];
  all: boolean;
  region: string | undefined;
  profile: string | undefined;
  app: string | undefined;
  context: Record<string, string>;
  json: boolean;
  showAll: boolean;
  yes: boolean;
  preDeploy: boolean;
  undeclaredOnly: boolean;
  declaredOnly: boolean;
  fail: boolean;
  noPrompt?: boolean;
  strict: boolean;
  removeUnrecorded: boolean;
  force: boolean;
  verbose: boolean;
  waitMs: number | undefined;
  assumeRole?: string;
}

/** Require stdout to be a TTY too: prompts write there, so a redirected run would hang unseen. */
export function isInteractive(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export function parseCommonArgs(args: string[], verb?: Verb): CommonArgs {
  const values: Record<string, string> = {};
  const found = new Set<string>();
  const stackNames: string[] = [];
  const context: Record<string, string> = {};
  let waitMs: number | undefined;

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === undefined) continue;
    if (!a.startsWith('-')) {
      stackNames.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const flag = eq > 0 ? a.slice(0, eq) : a;
    const inlineValue = eq > 0 ? a.slice(eq + 1) : undefined;

    if (VALUE_FLAGS.has(flag)) {
      let v: string;
      if (inlineValue !== undefined) {
        if (inlineValue === '') {
          throw new Error(`option "${flag}" requires a value — see cdkrd --help`);
        }
        v = inlineValue;
      } else {
        const next = args[i + 1];
        // An empty token is no value: `''` would shadow the `??` env fallbacks.
        if (next === undefined || next === '' || next.startsWith('-')) {
          throw new Error(`option "${flag}" requires a value — see cdkrd --help`);
        }
        v = next;
        i++;
      }
      if (flag === '-c' || flag === '--context') {
        const kvEq = v.indexOf('=');
        if (kvEq <= 0) {
          throw new Error(`option "${flag}" expects key=value, got "${v}" — see cdkrd --help`);
        }
        context[v.slice(0, kvEq)] = v.slice(kvEq + 1);
      } else {
        values[flag === '-a' ? '--app' : flag] = v;
      }
      continue;
    }
    if (BOOLEAN_FLAGS.has(flag)) {
      if (inlineValue !== undefined) {
        throw new Error(`option "${flag}" does not take a value — see cdkrd --help`);
      }
      found.add(flag);
      continue;
    }
    // --wait takes only the inline form: a separate token is ambiguous with a stack name.
    if (flag === '--wait') {
      waitMs = inlineValue === undefined ? DEFAULT_WAIT_MS : parseDurationMs(inlineValue);
      continue;
    }
    throw new Error(`unknown option "${a}" — see cdkrd --help`);
  }

  if (verb !== undefined) {
    const allowed = ALLOWED_FLAGS_BY_VERB[verb];
    for (const flag of found)
      if (!allowed.has(canonicalFlag(flag)))
        throw new Error(
          `option "${flag}" is not valid for the \`${verb}\` command — see cdkrd --help`
        );
    if (waitMs !== undefined && !allowed.has('--wait'))
      throw new Error(
        `option "--wait" is not valid for the \`${verb}\` command — see cdkrd --help`
      );
  }

  const has = (flag: string): boolean => found.has(flag);
  const scopes = ['--pre-deploy', '--declared-only', '--undeclared-only'].filter(has);
  if (scopes.length > 1) {
    throw new Error(`${scopes.join(' and ')} are mutually exclusive — see cdkrd --help`);
  }

  // Marks an explicit --profile, which must beat env credentials; a bare $AWS_PROFILE does not.
  if (values['--profile'] !== undefined) process.env.CDKRD_EXPLICIT_PROFILE = '1';
  // Assign noPrompt/assumeRole after the literal: growing it causes false tsgolint errors in other
  // files.
  const parsed: CommonArgs = {
    stackNames,
    all: has('--all'),
    context,
    region: values['--region'] ?? process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION,
    // cdk honors AWS_DEFAULT_PROFILE; without this fallback SDK clients can hit the wrong account.
    profile: values['--profile'] ?? process.env.AWS_PROFILE ?? process.env.AWS_DEFAULT_PROFILE,
    app: values['--app'] ?? process.env.CDKRD_APP,
    json: has('--json'),
    fail: has('--fail'),
    strict: has('--strict'),
    showAll: has('--show-all'),
    yes: has('--yes') || has('-y'),
    preDeploy: has('--pre-deploy'),
    undeclaredOnly: has('--undeclared-only'),
    declaredOnly: has('--declared-only'),
    removeUnrecorded: has('--remove-unrecorded'),
    force: has('--force'),
    verbose: has('--verbose') || has('-v'),
    waitMs,
  };
  parsed.noPrompt = has('--no-prompt');
  // `||`, not `??`: an empty $CDKRD_ASSUME_ROLE counts as unset.
  const assumeRole = values['--assume-role'] ?? (process.env.CDKRD_ASSUME_ROLE || undefined);
  if (assumeRole !== undefined) {
    validateAssumeRoleTemplate(assumeRole);
    parsed.assumeRole = assumeRole;
  }
  return parsed;
}
