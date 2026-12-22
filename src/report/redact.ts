import { createHash } from 'node:crypto';

// Secrets are masked in output and hashed in the baseline; only paths in REDACTED_VALUE_PATHS,
// with tier and counts unchanged.

// The hash prefix is deterministic and distinguishes rotated same-length secrets.
export function maskPlaceholder(value: unknown): string {
  if (typeof value === 'string') {
    const sig = createHash('sha256').update(value).digest('hex').slice(0, 8);
    return `<redacted:${value.length} chars:${sig}>`;
  }
  return '<redacted>';
}

interface RedactMatcher {
  pathRe: RegExp;
  redact: (value: unknown) => unknown;
}

const maskWhole = (value: unknown): unknown => maskPlaceholder(value);

const maskEntryValueField = (value: unknown): unknown => {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'Value' in value) {
    return {
      ...(value as Record<string, unknown>),
      Value: maskPlaceholder((value as Record<string, unknown>).Value),
    };
  }
  return maskPlaceholder(value);
};

const maskMapValues = (value: unknown): unknown => {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>))
      out[k] = maskPlaceholder(v);
    return out;
  }
  return maskPlaceholder(value);
};

// Container matchers handle a finding at an ancestor of the secret: mask only the secret sub-tree,
// and return a non-matching shape unchanged, never whole-masked.

const maskEnvironmentContainer = (value: unknown): unknown => {
  if (value && typeof value === 'object' && !Array.isArray(value) && 'Variables' in value) {
    return {
      ...(value as Record<string, unknown>),
      Variables: maskMapValues((value as Record<string, unknown>).Variables),
    };
  }
  return value;
};

const maskEnvVarArrayElement = (element: unknown): unknown => {
  if (element && typeof element === 'object' && !Array.isArray(element) && 'Value' in element) {
    return {
      ...(element as Record<string, unknown>),
      Value: maskPlaceholder((element as Record<string, unknown>).Value),
    };
  }
  return element;
};
// Accepts the whole array or a single element (per-element array-delta rendering).
const maskEnvVarArray = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(maskEnvVarArrayElement) : maskEnvVarArrayElement(value);

const REDACTED_VALUE_PATHS: Record<string, RedactMatcher[]> = {
  'AWS::Lambda::Function': [
    { pathRe: /(^|\.)Environment\.Variables\./, redact: maskWhole },
    { pathRe: /(^|\.)Environment\.Variables$/, redact: maskMapValues },
    // Container matchers go after the leaf matchers.
    { pathRe: /(^|\.)Environment$/, redact: maskEnvironmentContainer },
  ],
  'AWS::CodeBuild::Project': [
    { pathRe: /(^|\.)Environment\.EnvironmentVariables\.\d+\.Value$/, redact: maskWhole },
    { pathRe: /(^|\.)Environment\.EnvironmentVariables$/, redact: maskEnvVarArray },
  ],
  'AWS::EC2::LaunchTemplate': [
    { pathRe: /(^|\.)LaunchTemplateData\.UserData$/, redact: maskWhole },
  ],
  'AWS::ElasticBeanstalk::Environment': [
    {
      pathRe: /(^|\.)OptionSettings\[aws:elasticbeanstalk:application:environment\|/,
      redact: maskEntryValueField,
    },
  ],
};

export function redactValue(resourceType: string, path: string, value: unknown): unknown {
  const matchers = REDACTED_VALUE_PATHS[resourceType];
  if (!matchers) return value;
  if (isRedactedHashSentinel(value)) return '<redacted>';
  for (const m of matchers) {
    if (m.pathRe.test(path)) return m.redact(value);
  }
  return value;
}

export function isRedactedPath(resourceType: string, path: string): boolean {
  const matchers = REDACTED_VALUE_PATHS[resourceType];
  return !!matchers && matchers.some((m) => m.pathRe.test(path));
}

// `redacted: true` tells --json consumers a masked value apart from a literal `<redacted…>`
// string.
export function redactFinding<
  T extends {
    resourceType: string;
    path: string;
    desired?: unknown;
    actual?: unknown;
    arrayDelta?: unknown;
  },
>(f: T): T & { redacted?: true } {
  if (!isRedactedPath(f.resourceType, f.path)) return f;
  const out: T & { redacted?: true } = { ...f, redacted: true };
  if ('desired' in f && f.desired !== undefined)
    out.desired = redactValue(f.resourceType, f.path, f.desired);
  if ('actual' in f && f.actual !== undefined)
    out.actual = redactValue(f.resourceType, f.path, f.actual);
  if (f.arrayDelta && typeof f.arrayDelta === 'object') {
    out.arrayDelta = redactArrayDelta(f.resourceType, f.path, f.arrayDelta as ArrayDeltaShape);
  }
  return out;
}

interface ArrayDeltaShape {
  identityField: string;
  added: { id: string; value: unknown }[];
  removed: { id: string; value: unknown }[];
  changed: { id: string; recorded: unknown; actual: unknown }[];
}

function redactArrayDelta(resourceType: string, path: string, d: ArrayDeltaShape): ArrayDeltaShape {
  const mv = (v: unknown): unknown => redactValue(resourceType, path, v);
  return {
    identityField: d.identityField,
    added: d.added.map((a) => ({ id: a.id, value: mv(a.value) })),
    removed: d.removed.map((r) => ({ id: r.id, value: mv(r.value) })),
    changed: d.changed.map((c) => ({ id: c.id, recorded: mv(c.recorded), actual: mv(c.actual) })),
  };
}

// Hash input must go through canonicalizeBaselineForCompare, as on the compare path, or
// record-then-check drifts.

const REDACTION_HASH_KEY = '__cdkrdRedactedSha256__';

function stableStringify(v: unknown): string {
  const sortDeep = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(sortDeep);
    if (x && typeof x === 'object') {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(x as Record<string, unknown>).sort())
        out[k] = sortDeep((x as Record<string, unknown>)[k]);
      return out;
    }
    return x;
  };
  return JSON.stringify(sortDeep(v)) ?? 'null';
}

function hashOfCanonical(canonicalValue: unknown): string {
  return 'sha256:' + createHash('sha256').update(stableStringify(canonicalValue)).digest('hex');
}

export function redactedHashSentinel(canonicalValue: unknown): Record<string, string> {
  return { [REDACTION_HASH_KEY]: hashOfCanonical(canonicalValue) };
}

export function stableValueHash(value: unknown): string {
  return hashOfCanonical(value);
}

// Older baselines may hold plaintext (not a sentinel); they must keep comparing.
export function isRedactedHashSentinel(v: unknown): v is Record<string, string> {
  return (
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    Object.keys(v as object).length === 1 &&
    typeof (v as Record<string, unknown>)[REDACTION_HASH_KEY] === 'string'
  );
}

export function redactedHashOf(sentinelOrCanonical: unknown): string {
  return isRedactedHashSentinel(sentinelOrCanonical)
    ? (sentinelOrCanonical[REDACTION_HASH_KEY] ?? hashOfCanonical(sentinelOrCanonical))
    : hashOfCanonical(sentinelOrCanonical);
}
