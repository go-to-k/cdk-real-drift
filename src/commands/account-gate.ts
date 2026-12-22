import { GetCallerIdentityCommand, STSClient } from '@aws-sdk/client-sts';
import { CLIENT_TIMEOUTS, credentialScopeKey } from '../read/client-config.js';

export interface AccountMismatch {
  skip: boolean;
  message: string;
}

export type AccountGateVerb = 'check' | 'record' | 'ignore' | 'revert';

function mismatchTail(declaredAccount: string, verb: AccountGateVerb): string {
  return verb === 'revert'
    ? `refusing to revert (run with account-${declaredAccount} credentials to revert it)`
    : `skipped (run with account-${declaredAccount} credentials to ${verb} it)`;
}

export async function resolveCallerAccount(region: string): Promise<string | undefined> {
  try {
    const sts = new STSClient({ region, ...CLIENT_TIMEOUTS });
    const id = await sts.send(new GetCallerIdentityCommand({}));
    return id.Account;
  } catch {
    return undefined;
  }
}

export function classifyAccountMismatch(
  declaredAccount: string | undefined,
  callerAccount: string | undefined,
  verb: AccountGateVerb = 'check'
): AccountMismatch {
  if (declaredAccount && callerAccount && declaredAccount !== callerAccount) {
    return {
      skip: true,
      message: `stack is pinned to account ${declaredAccount} but the active credentials are for account ${callerAccount} — ${mismatchTail(declaredAccount, verb)}`,
    };
  }
  return { skip: false, message: '' };
}

export function classifyReadAccountMismatch(
  declaredAccount: string | undefined,
  readAccountId: string,
  verb: AccountGateVerb = 'check'
): AccountMismatch {
  if (declaredAccount && readAccountId !== declaredAccount) {
    return {
      skip: true,
      message: `compared against account ${readAccountId} but the stack is pinned to ${declaredAccount} — ${mismatchTail(declaredAccount, verb)}`,
    };
  }
  return { skip: false, message: '' };
}

export interface AccountGate {
  // Call before the gather to skip a proven mismatch. An unresolved caller account still proceeds,
  // so postRead is always required too.
  preRead: (declaredAccount: string | undefined, region: string) => Promise<AccountMismatch>;
  // Call after the gather, before anything consumes the live state.
  postRead: (declaredAccount: string | undefined, readAccountId: string) => AccountMismatch;
}

export function createAccountGate(verb: AccountGateVerb): AccountGate {
  const callerAccounts = new Map<string, string | undefined>();
  return {
    preRead: async (declaredAccount, region) => {
      if (!declaredAccount) return { skip: false, message: '' };
      const key = credentialScopeKey();
      if (!callerAccounts.has(key)) callerAccounts.set(key, await resolveCallerAccount(region));
      return classifyAccountMismatch(declaredAccount, callerAccounts.get(key), verb);
    },
    postRead: (declaredAccount, readAccountId) =>
      classifyReadAccountMismatch(declaredAccount, readAccountId, verb),
  };
}
