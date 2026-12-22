import {
  type CloudControlClient,
  DeleteResourceCommand,
  GetResourceRequestStatusCommand,
  type ProgressEvent,
  UpdateResourceCommand,
} from '@aws-sdk/client-cloudcontrol';
import { type RevertItem, toPatchDocument } from './plan.js';
import { classifyTransient, errorText, type RetryOptions, retryTransient } from './transient.js';

export interface ApplyResult {
  ok: boolean;
  error?: string;
  transient?: boolean;
  hint?: string;
}

const POLL_INTERVAL_MS = 2000;
const TIMEOUT_MS = 15 * 60 * 1000;
// A failed status poll is not a failed operation: re-poll the same token, since resending
// duplicates the mutation.
const MAX_POLL_READ_FAILURES = 10;

export function isAlreadyGone(e: unknown): boolean {
  const o = (e ?? {}) as { name?: unknown; message?: unknown };
  const name = typeof o.name === 'string' ? o.name : '';
  if (name === 'ResourceNotFoundException' || name === 'NotFoundException') return true;
  const m = (typeof o.message === 'string' ? o.message : '').toLowerCase();
  return m.includes('not found') || m.includes('does not exist') || m.includes('notfound');
}

export function isDependencyViolation(error: string | undefined): boolean {
  if (!error) return false;
  return /DependencyViolation|dependent object|still (in use|referenced|being used|depends on|contains|has (a |an |dependent |associated ))|cannot (be )?delete[d]?[^.]*because[^.]*(referenced|in use|dependent|attached|associated|member|child)|is (still )?(referenced|attached|associated|in use)/i.test(
    error
  );
}

// Must match none of transient.ts's TRANSIENT_PATTERNS, so retryTransient treats it as terminal.
const DEP_VIOLATION_TERMINAL = 'dependency-violation deferred to delete-batch pass loop';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function pollToCompletion(
  cc: CloudControlClient,
  first: ProgressEvent | undefined,
  poll: Pick<RetryOptions, 'sleep' | 'now'> = {}
): Promise<ApplyResult> {
  const doSleep = poll.sleep ?? sleep;
  const clock = poll.now ?? Date.now;
  let event = first;
  const token = event?.RequestToken;
  if (!token) return { ok: false, error: 'no request token returned' };
  const deadline = clock() + TIMEOUT_MS;
  let pollFailures = 0;
  while (clock() < deadline) {
    const status = event?.OperationStatus;
    if (status === 'SUCCESS') return { ok: true };
    if (status === 'FAILED' || status === 'CANCEL_COMPLETE') {
      const msg = event?.StatusMessage ?? status;
      const code = event?.ErrorCode;
      return { ok: false, error: code && !msg.includes(code) ? `${code}: ${msg}` : msg };
    }
    await doSleep(POLL_INTERVAL_MS);
    try {
      const polled = await cc.send(new GetResourceRequestStatusCommand({ RequestToken: token }));
      event = polled.ProgressEvent;
      pollFailures = 0;
    } catch (e) {
      const text = errorText(e);
      if (!classifyTransient(text).transient) return { ok: false, error: text };
      if (++pollFailures >= MAX_POLL_READ_FAILURES) {
        // This message must not contain a transient keyword, or retryTransient re-sends the
        // in-flight mutation.
        return {
          ok: false,
          error: `unable to confirm Cloud Control request status after ${MAX_POLL_READ_FAILURES} poll attempts (mutation NOT resent, to avoid a duplicate write)`,
        };
      }
    }
  }
  return { ok: false, error: 'timed out waiting for Cloud Control request' };
}

export async function applyRevertItem(
  cc: CloudControlClient,
  item: RevertItem,
  // Composite-id types (e.g. ECS Service) need the read path's adapted identifier, not the
  // physical id.
  identifier: string = item.physicalId,
  retry: RetryOptions = {}
): Promise<ApplyResult> {
  return retryTransient(async () => {
    try {
      const res = await cc.send(
        new UpdateResourceCommand({
          TypeName: item.resourceType,
          Identifier: identifier,
          PatchDocument: toPatchDocument(item),
        })
      );
      return await pollToCompletion(cc, res.ProgressEvent, retry);
    } catch (e) {
      return { ok: false, error: errorText(e) };
    }
  }, retry);
}

export interface BatchDeleteOutcome<T> {
  item: T;
  result: ApplyResult;
}

export async function applyRevertDeletes<T>(
  deleteItems: readonly T[],
  applyOne: (item: T) => Promise<ApplyResult>
): Promise<BatchDeleteOutcome<T>[]> {
  const results = new Map<number, ApplyResult>();
  let pending = deleteItems.map((item, index) => ({ item, index }));

  const maxPasses = Math.max(1, deleteItems.length);
  for (let pass = 0; pass < maxPasses && pending.length > 0; pass++) {
    const stillFailed: typeof pending = [];
    for (const p of pending) {
      const r = await applyOne(p.item);
      results.set(p.index, r);
      if (!r.ok) stillFailed.push(p);
    }
    if (stillFailed.length === pending.length) break;
    pending = stillFailed;
  }

  return deleteItems.map((item, index) => ({
    item,
    result: results.get(index) ?? { ok: false, error: 'delete not attempted' },
  }));
}

export async function applyRevertDelete(
  cc: CloudControlClient,
  item: RevertItem,
  identifier: string = item.physicalId,
  retry: RetryOptions = {}
): Promise<ApplyResult> {
  const oneDelete = async (): Promise<ApplyResult> => {
    try {
      const res = await cc.send(
        new DeleteResourceCommand({ TypeName: item.resourceType, Identifier: identifier })
      );
      const result = await pollToCompletion(cc, res.ProgressEvent, retry);
      if (!result.ok && isAlreadyGone({ message: result.error })) return { ok: true };
      return result;
    } catch (e) {
      const err = e as { name?: string; message?: string };
      if (isAlreadyGone(err)) return { ok: true };
      return { ok: false, error: errorText(e) };
    }
  };

  return retryDeleteDeferringDependencies(oneDelete, retry);
}

// Dependency violations skip in-item retry: only a later batch pass, after the blocker is deleted,
// clears them.
async function retryDeleteDeferringDependencies(
  oneDelete: () => Promise<ApplyResult>,
  retry: RetryOptions
): Promise<ApplyResult> {
  let deferredDepError: string | undefined;
  const guardedDelete = async (): Promise<ApplyResult> => {
    const r = await oneDelete();
    if (!r.ok && isDependencyViolation(r.error)) {
      deferredDepError = r.error;
      return { ok: false, error: DEP_VIOLATION_TERMINAL };
    }
    return r;
  };
  const r = await retryTransient(guardedDelete, retry);
  if (!r.ok && r.error === DEP_VIOLATION_TERMINAL) {
    return { ok: false, error: deferredDepError ?? DEP_VIOLATION_TERMINAL };
  }
  return r;
}

export async function applyRevertDeleteSdk(
  doDelete: () => Promise<void>,
  retry: RetryOptions = {}
): Promise<ApplyResult> {
  const oneDelete = async (): Promise<ApplyResult> => {
    try {
      await doDelete();
      return { ok: true };
    } catch (e) {
      if (isAlreadyGone(e)) return { ok: true };
      return { ok: false, error: errorText(e) };
    }
  };
  return retryDeleteDeferringDependencies(oneDelete, retry);
}
