// Cache only success or definitive denial; caching a transient failure would degrade every later
// stack in the region.
import { KMSClient, ListAliasesCommand } from '@aws-sdk/client-kms';
import { credentialScopeKey, READ_RETRY } from './client-config.js';

export interface ManagedAliasTargets {
  targets: Record<string, string>;
  denied: boolean;
  transient?: boolean;
}

const cache = new Map<string, ManagedAliasTargets>();

export function isDefinitiveDenial(err: unknown): boolean {
  const e = err as
    | { name?: string; code?: string; $metadata?: { httpStatusCode?: number } }
    | undefined;
  if (!e) return false;
  const definitive = /^(AccessDenied(Exception)?|UnauthorizedOperation)$/;
  if (e.name && definitive.test(e.name)) return true;
  if (e.code && definitive.test(e.code)) return true;
  return e.$metadata?.httpStatusCode === 403;
}

export async function fetchManagedAliasTargets(region: string): Promise<ManagedAliasTargets> {
  const key = `${credentialScopeKey()}|${region}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const targets: Record<string, string> = {};
  try {
    const c = new KMSClient({ region, ...READ_RETRY });
    let marker: string | undefined;
    do {
      const r = await c.send(new ListAliasesCommand({ Marker: marker, Limit: 100 }));
      for (const a of r.Aliases ?? []) {
        if (a.AliasName?.startsWith('alias/aws/') && a.TargetKeyId)
          targets[a.AliasName] = a.TargetKeyId;
      }
      marker = r.Truncated ? r.NextMarker : undefined;
    } while (marker);
    const result: ManagedAliasTargets = { targets, denied: false };
    cache.set(key, result);
    return result;
  } catch (e) {
    if (isDefinitiveDenial(e)) {
      const result: ManagedAliasTargets = { targets: {}, denied: true };
      cache.set(key, result);
      return result;
    }
    return { targets: {}, denied: true, transient: true };
  }
}

export function kmsListAliasesDeniedWarning(region: string): string {
  return (
    `warning: ${region}: kms:ListAliases denied — managed-KMS-alias drift detection is degraded. ` +
    `Whether a live key is still the AWS-managed default (alias/aws/*) cannot be verified, so those ` +
    `values are reported as unreadable / not compared. Grant kms:ListAliases for full coverage.`
  );
}

export function kmsListAliasesTransientWarning(region: string): string {
  return (
    `warning: ${region}: kms:ListAliases failed transiently (throttle/network) — ` +
    `managed-KMS-alias drift detection is degraded for THIS stack and will be retried for ` +
    `the next stack in the region. This is NOT an IAM permission problem; no action is needed.`
  );
}

/**
 * A transient failure must not stamp the denied set, or a later genuine denial in the region is
 * silenced.
 */
export function kmsWarnDecision(
  region: string,
  resolved: Pick<ManagedAliasTargets, 'denied' | 'transient'>,
  deniedWarned: boolean,
  transientWarned: boolean
): { warning: string | null; stampDenied: boolean; stampTransient: boolean } {
  if (!resolved.denied) return { warning: null, stampDenied: false, stampTransient: false };
  if (resolved.transient) {
    return {
      warning: transientWarned ? null : kmsListAliasesTransientWarning(region),
      stampDenied: false,
      stampTransient: !transientWarned,
    };
  }
  return {
    warning: deniedWarned ? null : kmsListAliasesDeniedWarning(region),
    stampDenied: !deniedWarned,
    stampTransient: false,
  };
}

export const MANAGED_KEY_ALIAS_PATHS: Record<string, Record<string, string>> = {
  'AWS::DynamoDB::Table': { 'SSESpecification.KMSMasterKeyId': 'alias/aws/dynamodb' },
  'AWS::DynamoDB::GlobalTable': {
    'Replicas.*.SSESpecification.KMSMasterKeyId': 'alias/aws/dynamodb',
  },
  'AWS::OpenSearchService::Domain': { 'EncryptionAtRestOptions.KmsKeyId': 'alias/aws/es' },
};

// Live value is a key ARN but ListAliases gives a bare key id, so compare the trailing segment.
const keyIdOf = (s: string): string => s.slice(s.lastIndexOf('/') + 1);

export function shouldFoldManagedServiceKey(
  resourceType: string,
  schemaPath: string,
  liveValue: unknown,
  aliasTargets?: Record<string, string>
): boolean {
  const alias = MANAGED_KEY_ALIAS_PATHS[resourceType]?.[schemaPath];
  if (!alias) return false;
  const target = aliasTargets?.[alias];
  // An unresolved alias must surface: folding could hide a swap to a customer-managed key.
  if (!target) return false;
  if (typeof liveValue !== 'string') return true;
  return keyIdOf(liveValue) === keyIdOf(target);
}

export function typeNeedsManagedKeyResolution(resourceType: string): boolean {
  return resourceType in MANAGED_KEY_ALIAS_PATHS;
}

export function usesManagedKmsAlias(v: unknown): boolean {
  if (typeof v === 'string') return v.startsWith('alias/aws/');
  if (Array.isArray(v)) return v.some(usesManagedKmsAlias);
  if (v && typeof v === 'object') return Object.values(v).some(usesManagedKmsAlias);
  return false;
}
