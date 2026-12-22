export function isStackNotDeployed(e: unknown): boolean {
  // A failed `--assume-role` is never "not deployed": do not pattern-match its free-text STS
  // message.
  if (e instanceof AssumeRoleError) return false;
  const msg = (e as { message?: string })?.message ?? String(e);
  return /does not exist/i.test(msg) || (/ValidationError/i.test(msg) && /stack/i.test(msg));
}

export class AssumeRoleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AssumeRoleError';
  }
}

export class StackNotCheckableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StackNotCheckableError';
  }
}

// ROLLBACK_COMPLETE (failed initial create, all resources deleted) is skip;
// UPDATE_ROLLBACK_COMPLETE keeps resources and is ok.
export function classifyStackStatus(status: string | undefined): {
  kind: 'ok' | 'skip' | 'warn';
  message: string;
} {
  const s = status ?? '';
  if (s === 'REVIEW_IN_PROGRESS')
    return {
      kind: 'skip',
      message:
        'in REVIEW_IN_PROGRESS — a change set was created but never deployed, so there is no deployed state to check',
    };
  if (s === 'DELETE_IN_PROGRESS')
    return {
      kind: 'skip',
      message: 'is being deleted (DELETE_IN_PROGRESS) — nothing stable to check',
    };
  if (s === 'ROLLBACK_COMPLETE')
    return {
      kind: 'skip',
      message:
        'in ROLLBACK_COMPLETE — the initial create failed and rolled back, deleting every resource, so there is no deployed state to check; delete and re-deploy',
    };
  if (s.endsWith('_IN_PROGRESS'))
    return {
      kind: 'warn',
      message: `stack is mid-operation (${s}) — live state is in flux, so drift results may be transient`,
    };
  if (s.endsWith('_FAILED'))
    return {
      kind: 'warn',
      message: `stack is in a failed state (${s}) — the deployed template may not match live reality, so drift results may be unreliable`,
    };
  return { kind: 'ok', message: '' };
}

// Means deleted out of band, not "target unresolvable from the template" (that is undefined →
// skipped).
const NOT_FOUND_ERROR_NAMES = new Set([
  'ResourceNotFoundException',
  'NoSuchBucket',
  'NoSuchBucketPolicy',
  'QueueDoesNotExist',
  'AWS.SimpleQueueService.NonExistentQueue',
  'NotFoundException',
  'NoSuchEntity',
  'NoSuchEntityException',
  'InvalidAllocationID.NotFound',
  'InvalidAddress.NotFound',
  'InvalidLaunchTemplateId.NotFound',
  'InvalidNetworkAclID.NotFound',
  'InvalidClientVpnEndpointId.NotFound',
  'EntityNotFoundException',
  'DBClusterNotFoundFault',
  'DBInstanceNotFoundFault',
  'ResourceNotFoundFault',
  'ClusterNotFoundFault',
  'ParameterGroupNotFoundFault',
  'SubnetGroupNotFoundFault',
  'CacheParameterGroupNotFoundFault',
  'NoSuchHostedZone',
  'NamespaceNotFound',
  'ServiceNotFound',
  'RuleSetDoesNotExistException',
  'RuleDoesNotExistException',
  'ResourceGoneError',
]);

// Parent exists but the keyed resource is absent (deleted); an unresolvable target returns
// undefined instead.
export class ResourceGoneError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ResourceGoneError';
  }
}

export function isResourceNotFoundError(e: unknown): boolean {
  const name = (e as { name?: string })?.name ?? '';
  if (NOT_FOUND_ERROR_NAMES.has(name)) return true;
  const code = (e as { Code?: string })?.Code ?? '';
  return NOT_FOUND_ERROR_NAMES.has(code);
}

/**
 * AssumeRoleError passes through verbatim: its STS text would otherwise be rewritten into generic
 * credential hints.
 */
export function topLevelErrorMessage(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e);
  if (e instanceof AssumeRoleError) return `error: ${msg}`;
  if (/credential|could not load cred|security token/i.test(msg))
    return 'error: no AWS credentials available. Configure them (aws configure / AWS_PROFILE / env vars) and retry.';
  if (/stack/i.test(msg) && /(does not exist|ValidationError)/i.test(msg))
    return 'error: stack not found in this account/region. Check the stack name and --region.';
  if (/AccessDenied|not authorized/i.test(msg)) return `error: access denied — ${msg}`;
  return `error: ${msg}`;
}
