// Only the error text is available to classify; a transient revert failure is one where a later
// retry succeeds.

export interface TransientVerdict {
  transient: boolean;
  hint?: string;
}

const RETRY_HINT = 'the resource is still applying a previous update — retry in a few minutes';
const THROTTLE_HINT = 'AWS throttled the request — retry shortly';

// First match wins. Keep patterns specific: a false positive turns a permanent failure into wasted
// backoff and a misleading hint.
const TRANSIENT_PATTERNS: readonly { pattern: RegExp; hint: string }[] = [
  {
    pattern: /RSLVR-00705|currently updating/i,
    hint:
      'the resource is still applying a previous update (async propagation) — ' +
      'retry in a few minutes',
  },
  {
    pattern:
      /ConcurrentModificationException|OperationInProgressException|OperationAbortedException|ResourceConflictException|ConflictException|\bResourceConflict\b|\bNetworkFailure\b|\bInternalFailure\b|\bServiceInternalError\b/i,
    hint: RETRY_HINT,
  },
  {
    pattern:
      /another (operation|update|change|request)[^.]*in progress|operation[^.]*(already )?in progress|update[^.]*in progress|modification[^.]*in progress|(currently )?being (created|updated|modified|deleted|provisioned)|is not in a stable state|resource is in use|please try again|try again (later|in a few)/i,
    hint: RETRY_HINT,
  },
  // RDS-style "invalid state" faults mean mid-modify, so they are retryable; a DAX parameter group
  // stays "applying" briefly after an update.
  {
    pattern:
      /InvalidDBInstanceState|InvalidDBClusterState|InvalidClusterState|InvalidParameterGroupState|InvalidReplicationGroupState|InvalidCacheClusterState|InvalidGlobalClusterState|is not (currently )?in (the |an? )?available state/i,
    hint: RETRY_HINT,
  },
  {
    pattern:
      /ThrottlingException|ThrottledException|TooManyRequestsException|RequestThrottled|RequestLimitExceeded|ServiceUnavailable|\bThrottling\b|rate exceeded/i,
    hint: THROTTLE_HINT,
  },
];

export function errorText(e: unknown): string {
  if (typeof e === 'string') return e;
  const o = (e ?? {}) as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof o.name === 'string' ? o.name : typeof o.code === 'string' ? o.code : '';
  const message = typeof o.message === 'string' ? o.message : '';
  if (name && (!message || !message.includes(name))) {
    return message ? `${name}: ${message}` : name;
  }
  return message || String(e);
}

export function classifyTransient(error: string | undefined): TransientVerdict {
  if (!error) return { transient: false };
  for (const { pattern, hint } of TRANSIENT_PATTERNS) {
    if (pattern.test(error)) return { transient: true, hint };
  }
  return { transient: false };
}

export interface RetryableResult {
  ok: boolean;
  error?: string;
  transient?: boolean;
  hint?: string;
}

export interface RetryOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  // Wall-clock deadline (ms epoch); when set, maxAttempts is ignored.
  deadlineMs?: number;
  now?: () => number;
  onRetry?: (info: { attempt: number; delayMs: number; hint?: string }) => void;
  sleep?: (ms: number) => Promise<void>;
}

export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_BASE_DELAY_MS = 3000;
export const DEFAULT_MAX_DELAY_MS = 30_000;
export const DEFAULT_WAIT_MS = 10 * 60 * 1000;

// A bare number is SECONDS.
export function parseDurationMs(raw: string): number {
  const m = /^(\d+)(s|m|h)?$/.exec(raw.trim());
  if (!m) {
    throw new Error(`invalid --wait duration "${raw}" — use e.g. 90, 30s, 5m, 1h`);
  }
  const n = Number(m[1]);
  const unit = m[2] ?? 's';
  const scale = unit === 'h' ? 3_600_000 : unit === 'm' ? 60_000 : 1000;
  return n * scale;
}

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// `op` must catch its own throws into `{ ok:false, error }`; it is re-invoked verbatim on each
// try.
export async function retryTransient<T extends RetryableResult>(
  op: () => Promise<T>,
  opts: RetryOptions = {}
): Promise<T> {
  const max = opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const base = opts.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const cap = opts.maxDelayMs ?? DEFAULT_MAX_DELAY_MS;
  const doSleep = opts.sleep ?? realSleep;
  const clock = opts.now ?? Date.now;
  const deadline = opts.deadlineMs;
  let result = await op();
  let attempt = 1;
  while (!result.ok) {
    const verdict = classifyTransient(result.error);
    if (!verdict.transient) return result;
    const more = deadline !== undefined ? clock() < deadline : attempt < max;
    if (!more) return { ...result, transient: true, hint: verdict.hint };
    const wait =
      deadline !== undefined
        ? Math.max(0, Math.min(base * attempt, cap, deadline - clock()))
        : Math.min(base * attempt, cap);
    opts.onRetry?.({ attempt, delayMs: wait, ...(verdict.hint && { hint: verdict.hint }) });
    await doSleep(wait);
    attempt++;
    result = await op();
  }
  return result;
}
