import { describe, expect, it } from 'vite-plus/test';
import {
  classifyStackStatus,
  isResourceNotFoundError,
  isStackNotDeployed,
  ResourceGoneError,
} from '../src/aws-errors.js';

const named = (name: string): Error => Object.assign(new Error(name), { name });

describe('isResourceNotFoundError', () => {
  it('matches every override + CC not-found error name', () => {
    for (const n of [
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
      'NamespaceNotFound',
      'ServiceNotFound',
      'ResourceNotFoundFault',
      'ClusterNotFoundFault',
      'ParameterGroupNotFoundFault',
      'SubnetGroupNotFoundFault',
      'CacheParameterGroupNotFoundFault',
      'NoSuchHostedZone',
      'RuleSetDoesNotExistException',
      'RuleDoesNotExistException',
    ]) {
      expect(isResourceNotFoundError(named(n))).toBe(true);
    }
  });

  it('also matches the legacy .Code field shape', () => {
    expect(isResourceNotFoundError({ Code: 'NoSuchBucket' })).toBe(true);
  });

  it('recognizes ResourceGoneError so a list/describe-absent reader maps to deleted', () => {
    expect(isResourceNotFoundError(new ResourceGoneError('record absent from zone'))).toBe(true);
  });

  it('does NOT match unrelated errors (throttling / access denied)', () => {
    expect(isResourceNotFoundError(named('ThrottlingException'))).toBe(false);
    expect(isResourceNotFoundError(named('AccessDenied'))).toBe(false);
    expect(isResourceNotFoundError(new Error('boom'))).toBe(false);
  });
});

describe('isStackNotDeployed', () => {
  it('matches CFn does-not-exist / ValidationError stack errors', () => {
    expect(isStackNotDeployed(new Error('Stack with id X does not exist'))).toBe(true);
    expect(isStackNotDeployed(named('ValidationError'))).toBe(false);
  });
});

describe('classifyStackStatus (stack-state checkability)', () => {
  it('REVIEW_IN_PROGRESS → skip (change set never deployed)', () => {
    const c = classifyStackStatus('REVIEW_IN_PROGRESS');
    expect(c.kind).toBe('skip');
    expect(c.message).toMatch(/never deployed/);
  });

  it('DELETE_IN_PROGRESS → skip (being deleted)', () => {
    expect(classifyStackStatus('DELETE_IN_PROGRESS').kind).toBe('skip');
  });

  it('other *_IN_PROGRESS → warn (mid-operation)', () => {
    for (const s of ['UPDATE_IN_PROGRESS', 'CREATE_IN_PROGRESS', 'UPDATE_ROLLBACK_IN_PROGRESS']) {
      const c = classifyStackStatus(s);
      expect(c.kind).toBe('warn');
      expect(c.message).toContain(s);
    }
  });

  it('*_FAILED → warn (may not match reality)', () => {
    for (const s of ['CREATE_FAILED', 'UPDATE_FAILED', 'UPDATE_ROLLBACK_FAILED']) {
      expect(classifyStackStatus(s).kind).toBe('warn');
    }
  });

  it('ROLLBACK_COMPLETE → skip (initial create failed and rolled back — resources deleted)', () => {
    const c = classifyStackStatus('ROLLBACK_COMPLETE');
    expect(c.kind).toBe('skip');
    expect(c.message).toMatch(/create failed and rolled back/);
  });

  it('UPDATE_ROLLBACK_COMPLETE → ok (keeps the prior deployed reality)', () => {
    expect(classifyStackStatus('UPDATE_ROLLBACK_COMPLETE').kind).toBe('ok');
  });

  it('stable *_COMPLETE states (incl. import complete) → ok', () => {
    for (const s of [
      'CREATE_COMPLETE',
      'UPDATE_COMPLETE',
      'UPDATE_ROLLBACK_COMPLETE',
      'IMPORT_COMPLETE',
      undefined,
    ]) {
      expect(classifyStackStatus(s).kind).toBe('ok');
    }
  });
});
