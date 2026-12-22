import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { fromTemporaryCredentials } from '@aws-sdk/credential-providers';
import { AssumeRoleError } from '../aws-errors.js';
import type { Verb } from '../cli-args.js';
import { isRoleArn, needsAccount, resolveAssumeRoleArn } from './assume-role-arn.js';
import {
  AMBIENT_CREDENTIALS,
  CLIENT_TIMEOUTS,
  clientRequestHandler,
  type RoleScope,
  roleScope,
} from './client-config.js';

type CredentialProvider = RoleScope['provider'];
type Credentials = Awaited<ReturnType<CredentialProvider>>;

// Refresh early so in-flight requests never carry expiring credentials.
const REFRESH_BEFORE_EXPIRY_MS = 5 * 60_000;

/** Failures are not cached. Memoizing avoids STS throttling from the many SDK clients. */
export function memoizeCredentials(base: () => Promise<Credentials>): () => Promise<Credentials> {
  let value: Credentials | undefined;
  let inflight: Promise<Credentials> | undefined;
  const fresh = (c: Credentials): boolean =>
    c.expiration === undefined || c.expiration.getTime() - Date.now() > REFRESH_BEFORE_EXPIRY_MS;
  return () => {
    if (value && fresh(value)) return Promise.resolve(value);
    inflight ??= base()
      .then((c) => {
        value = c;
        return c;
      })
      .finally(() => {
        inflight = undefined;
      });
    return inflight;
  };
}

function describeAssumeFailure(roleArn: string, e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  const name = (e as { name?: string })?.name ?? '';
  const denied = /AccessDenied|not authorized/i.test(`${name} ${msg}`);
  return (
    `cannot assume role ${roleArn} (--assume-role): ${msg}` +
    (denied
      ? ' — the calling identity needs sts:AssumeRole on this role, and the trust policy of the role must allow that identity'
      : '')
  );
}

// Key includes region: fromTemporaryCredentials pins its STS client to it, and one region's STS
// failure must not affect others.
const providers = new Map<string, CredentialProvider>();

function providerFor(roleArn: string, region: string, verb: Verb): CredentialProvider {
  const key = `${roleArn}|${region}`;
  let p = providers.get(key);
  if (!p) {
    const assume = fromTemporaryCredentials({
      params: { RoleArn: roleArn, RoleSessionName: `cdkrd-${verb}` },
      // Must be ambient credentials, never CLIENT_CREDENTIALS, which inside a role scope is this
      // very provider.
      masterCredentials: AMBIENT_CREDENTIALS,
      clientConfig: { region, requestHandler: clientRequestHandler() },
    });
    const memo = memoizeCredentials(async () => {
      try {
        return await assume();
      } catch (e) {
        throw new AssumeRoleError(describeAssumeFailure(roleArn, e));
      }
    });
    p = () => memo();
    providers.set(key, p);
  }
  return p;
}

let ambientAccount: Promise<string | undefined> | undefined;

// Must use AMBIENT_CREDENTIALS, never a previous stack's assumed role.
async function resolveAmbientAccount(region: string): Promise<string | undefined> {
  ambientAccount ??= (async () => {
    try {
      const sts = new STSClient({ region, ...CLIENT_TIMEOUTS, credentials: AMBIENT_CREDENTIALS });
      return (await sts.send(new GetCallerIdentityCommand({}))).Account;
    } catch {
      return undefined;
    }
  })();
  const account = await ambientAccount;
  // Do not cache a failure: one transient STS error would otherwise fail every later env-agnostic
  // stack of the run.
  if (account === undefined) ambientAccount = undefined;
  return account;
}

const failing = (roleArn: string, error: Error): RoleScope => ({
  roleArn,
  // Fail closed: a failed scope must never fall back to the ambient identity.
  provider: () => Promise.reject(error),
  error,
});

export async function stackRoleScope(
  template: string | undefined,
  stack: { account: string | undefined; region: string },
  verb: Verb
): Promise<RoleScope | undefined> {
  if (template === undefined) return undefined;
  let account = stack.account;
  if (account === undefined && needsAccount(template)) {
    account = await resolveAmbientAccount(stack.region);
    if (account === undefined) {
      return failing(
        template,
        new AssumeRoleError(
          `cannot resolve {account} in --assume-role ${template}: the stack has no env.account ` +
            `and sts:GetCallerIdentity failed for the calling identity`
        )
      );
    }
  }
  const roleArn = resolveAssumeRoleArn(template, account ?? '', stack.region);
  if (!isRoleArn(roleArn)) {
    return failing(
      roleArn,
      new AssumeRoleError(`--assume-role resolved to ${roleArn}, which is not an IAM role ARN`)
    );
  }
  const provider = providerFor(roleArn, stack.region, verb);
  try {
    await provider();
  } catch (e) {
    return failing(roleArn, e instanceof Error ? e : new AssumeRoleError(String(e)));
  }
  return { roleArn, provider };
}

/**
 * Call synchronously in the loop body: enterWith inside an awaited helper does not reach the
 * caller.
 */
export function enterRoleScope(scope: RoleScope | undefined): void {
  if (scope === undefined) return;
  roleScope.enterWith(scope);
  if (scope.error) throw scope.error;
}

export function resetAssumeRoleState(): void {
  providers.clear();
  ambientAccount = undefined;
}
