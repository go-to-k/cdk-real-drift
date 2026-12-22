import { FREE_FORM_MAP_PARENTS } from './cc-api-strip.js';

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isPolicyDoc(v: unknown): v is Record<string, unknown> {
  if (!isObj(v) || !('Statement' in v)) return false;
  // Must require Effect: a user free-form field named Statement is not a policy (mirrors
  // isPolicyStatementArray in classify.ts).
  const looksLikeStatement = (el: unknown): boolean => isObj(el) && 'Effect' in el;
  const s = v.Statement;
  return Array.isArray(s) ? s.every(looksLikeStatement) : looksLikeStatement(s);
}

function parsePolicyString(s: string): Record<string, unknown> | null {
  for (const candidate of [s, safeDecode(s)]) {
    try {
      const parsed = JSON.parse(candidate);
      if (isPolicyDoc(parsed)) return parsed;
    } catch {
      /** not JSON */
    }
  }
  return null;
}
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function toSortedArray(v: unknown): unknown {
  const arr = Array.isArray(v) ? [...v] : [v];
  return arr.map((x) => (isObj(x) ? sortKeys(x) : x)).sort(byJson);
}
function byJson(a: unknown, b: unknown): number {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  return sa < sb ? -1 : sa > sb ? 1 : 0;
}
function sortKeys(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}

const ARRAYISH_KEYS = new Set(['Action', 'NotAction', 'Resource', 'NotResource']);

function canonicalizeCondition(v: unknown): unknown {
  if (!isObj(v)) return v;
  const out: Record<string, unknown> = {};
  for (const op of Object.keys(v)) {
    const body = v[op];
    if (!isObj(body)) {
      out[op] = body;
      continue;
    }
    const inner: Record<string, unknown> = {};
    for (const key of Object.keys(body)) inner[key] = toSortedArray(body[key]);
    out[op] = inner;
  }
  return out;
}

function canonicalizeStatement(s: unknown): unknown {
  if (!isObj(s)) return s;
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(s).sort()) {
    const v = s[k];
    // Never drop numeric Sids: S3, SQS and SNS do not auto-assign them.
    if (ARRAYISH_KEYS.has(k)) out[k] = toSortedArray(v);
    else if (k === 'Principal' || k === 'NotPrincipal') out[k] = canonicalizePrincipal(v);
    else if (k === 'Condition') out[k] = canonicalizeCondition(v);
    else out[k] = v;
  }
  return out;
}

// Subtract AWS-appended log-delivery statements only in the exact safe shape; a broader grant or
// missing source condition must surface as drift.
const AWS_LOG_DELIVERY_ALLOWED_ACTIONS = new Set([
  's3:PutObject',
  's3:GetBucketAcl',
  'logs:CreateLogStream',
  'logs:PutLogEvents',
  'firehose:PutRecord',
  'firehose:PutRecordBatch',
]);
function isAwsManagedLogDeliveryStatement(s: unknown): boolean {
  if (!isObj(s)) return false;
  const sid = s.Sid;
  if (typeof sid !== 'string' || !LOG_DELIVERY_SID_RE.test(sid)) return false;
  const principal = s.Principal;
  if (!isObj(principal)) return false;
  const svc = principal.Service;
  const services = Array.isArray(svc) ? svc : [svc];
  if (!services.includes('delivery.logs.amazonaws.com')) return false;
  if (s.Effect !== 'Allow') return false;
  const actionRaw = s.Action;
  const actions = Array.isArray(actionRaw) ? actionRaw : [actionRaw];
  if (actions.length === 0) return false;
  if (!actions.every((a) => typeof a === 'string' && AWS_LOG_DELIVERY_ALLOWED_ACTIONS.has(a)))
    return false;
  return hasSourceCondition(s.Condition);
}
const SOURCE_CONDITION_KEYS = new Set(['aws:sourceaccount', 'aws:sourcearn']);
function hasSourceCondition(cond: unknown): boolean {
  if (!isObj(cond)) return false;
  return Object.values(cond).some(
    (body) =>
      isObj(body) && Object.keys(body).some((k) => SOURCE_CONDITION_KEYS.has(k.toLowerCase()))
  );
}

const LOG_DELIVERY_SID_RE = /^AWSLogDelivery/;

/**
 * Declared AWSLogDelivery* Sids are passed as keepLogDeliverySids so they are compared, not
 * subtracted.
 */
export function collectLogDeliverySids(v: unknown, out = new Set<string>()): Set<string> {
  if (typeof v === 'string') {
    const p = parsePolicyString(v);
    if (p) collectLogDeliverySids(p, out);
  } else if (Array.isArray(v)) {
    for (const el of v) collectLogDeliverySids(el, out);
  } else if (isObj(v)) {
    if ('Effect' in v && typeof v.Sid === 'string' && LOG_DELIVERY_SID_RE.test(v.Sid))
      out.add(v.Sid);
    for (const val of Object.values(v)) collectLogDeliverySids(val, out);
  }
  return out;
}
function canonicalizePrincipal(v: unknown): unknown {
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v).sort()) {
      const arr = (Array.isArray(v[k]) ? v[k] : [v[k]]) as unknown[];
      out[k] = arr.map(normalizeAccountPrincipal).sort(byJson);
    }
    return out;
  }
  return v;
}

function normalizeAccountPrincipal(v: unknown): unknown {
  if (typeof v === 'string') {
    const m = /^arn:aws[a-z-]*:iam::(\d{12}):root$/.exec(v);
    if (m) return m[1];
  }
  return v;
}

// Fill Version only when all keys are policy grammar: some resource models
// (AWS::Events::EventBusPolicy) merely have a Statement key.
const POLICY_GRAMMAR_KEYS = new Set(['Version', 'Id', 'Statement']);
// IAM treats an absent Version as 2008-10-17.
const IAM_DEFAULT_POLICY_VERSION = '2008-10-17';

export function canonicalizePolicy(
  doc: Record<string, unknown>,
  keepLogDeliverySids?: ReadonlySet<string>
): Record<string, unknown> {
  const rawStatements = Array.isArray(doc.Statement) ? doc.Statement : [doc.Statement];
  const statements = rawStatements.filter(
    (s) =>
      !isAwsManagedLogDeliveryStatement(s) ||
      keepLogDeliverySids?.has((s as Record<string, unknown>).Sid as string) === true
  );
  // Keep all top-level keys (e.g. Id), or changes to them are hidden.
  const out: Record<string, unknown> = {
    ...doc,
    Statement: statements.map(canonicalizeStatement).sort(byJson),
  };
  // Fill, don't drop, Version: 2012-10-17 differs in meaning from the absent default and must be
  // reported.
  if (doc.Version === undefined) {
    if (Object.keys(doc).every((k) => POLICY_GRAMMAR_KEYS.has(k)))
      out.Version = IAM_DEFAULT_POLICY_VERSION;
    else delete out.Version;
  }
  return out;
}

// AWS reads back an OAI CanonicalUser principal as a cloudfront:user ARN; unresolved OAI ids stay
// as-is so repointing still surfaces.
const OAI_USER_ARN_RE =
  /^arn:aws[a-z-]*:iam::cloudfront:user\/CloudFront Origin Access Identity (.+)$/;

function rewriteOaiPrincipal(
  principal: Record<string, unknown>,
  oaiCanonicalIds: Record<string, string>
): Record<string, unknown> {
  const awsRaw = principal.AWS;
  if (awsRaw === undefined) return principal;
  const awsArr = Array.isArray(awsRaw) ? awsRaw : [awsRaw];
  const remainingAws: unknown[] = [];
  const resolvedCanonical: string[] = [];
  for (const entry of awsArr) {
    const oaiId = typeof entry === 'string' ? OAI_USER_ARN_RE.exec(entry)?.[1] : undefined;
    const canonical = oaiId ? oaiCanonicalIds[oaiId] : undefined;
    if (canonical) resolvedCanonical.push(canonical);
    else remainingAws.push(entry);
  }
  if (resolvedCanonical.length === 0) return principal;
  const out: Record<string, unknown> = { ...principal };
  if (remainingAws.length === 0) delete out.AWS;
  else out.AWS = remainingAws.length === 1 ? remainingAws[0] : remainingAws;
  const existing =
    out.CanonicalUser === undefined
      ? []
      : Array.isArray(out.CanonicalUser)
        ? out.CanonicalUser
        : [out.CanonicalUser];
  const merged = [...existing, ...resolvedCanonical];
  out.CanonicalUser = merged.length === 1 ? merged[0] : merged;
  return out;
}

export function rewriteOaiPrincipalsDeep(
  v: unknown,
  oaiCanonicalIds: Record<string, string>
): unknown {
  if (oaiCanonicalIds === undefined || Object.keys(oaiCanonicalIds).length === 0) return v;
  if (Array.isArray(v)) return v.map((x) => rewriteOaiPrincipalsDeep(x, oaiCanonicalIds));
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v)) {
      if ((k === 'Principal' || k === 'NotPrincipal') && isObj(val)) {
        out[k] = rewriteOaiPrincipal(val, oaiCanonicalIds);
      } else {
        out[k] = rewriteOaiPrincipalsDeep(val, oaiCanonicalIds);
      }
    }
    return out;
  }
  return v;
}

function canonicalizeJsonText(s: string): string {
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === 'object') return JSON.stringify(sortDeep(parsed));
  } catch {
    /** not JSON */
  }
  return s;
}
function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort())
      out[k] = sortDeep((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
}

export function normalizePoliciesDeep(
  v: unknown,
  keepLogDeliverySids?: ReadonlySet<string>
): unknown {
  return normWalk(v, false, keepLogDeliverySids);
}

// freeForm subtrees are user data stored verbatim by AWS: never canonicalize them; the flag is
// sticky downward.
function normWalk(v: unknown, freeForm: boolean, keep?: ReadonlySet<string>): unknown {
  if (typeof v === 'string') {
    if (freeForm) return v;
    const p = parsePolicyString(v);
    if (p) return canonicalizePolicy(p, keep);
    return canonicalizeJsonText(v);
  }
  if (Array.isArray(v)) return v.map((el) => normWalk(el, freeForm, keep));
  if (!freeForm && isPolicyDoc(v)) return canonicalizePolicy(v, keep);
  if (isObj(v)) {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v))
      out[k] = normWalk(val, freeForm || FREE_FORM_MAP_PARENTS.has(k), keep);
    return out;
  }
  return v;
}
