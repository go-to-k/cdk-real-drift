// Either side may be the ARN. Region/account are compared only when the ARN carries them; some
// ARNs (S3) leave them empty.
export function isArnNameMatch(
  desired: unknown,
  actual: unknown,
  opts?: { accountId?: string; region?: string }
): boolean {
  if (typeof desired !== 'string' || typeof actual !== 'string') return false;
  const dArn = desired.startsWith('arn:');
  const aArn = actual.startsWith('arn:');
  if (dArn === aArn) return false;
  const arn = dArn ? desired : actual;
  const name = dArn ? actual : desired;
  return arnMatchesName(arn, name, opts);
}

function arnMatchesName(
  arn: string,
  name: string,
  opts?: { accountId?: string; region?: string }
): boolean {
  if (name.length === 0) return false;
  // Match a complete final component only; a raw suffix match would equate different objects.
  const afterColon = arn.slice(arn.lastIndexOf(':') + 1);
  const afterSlash = afterColon.includes('/')
    ? afterColon.slice(afterColon.lastIndexOf('/') + 1)
    : afterColon;
  const seg = arn.split(':');
  const colonId = seg.length >= 7 ? seg.slice(6).join(':') : afterColon;
  // With a colon inside the resource id, the last segment is only a qualifier, so only the whole
  // id may match.
  if (seg.length >= 8) {
    if (name !== colonId) return false;
  } else if (name !== afterColon && name !== afterSlash && name !== colonId) return false;
  const arnRegion = seg[3] ?? '';
  const arnAccount = seg[4] ?? '';
  if (opts?.region && arnRegion && arnRegion !== opts.region) return false;
  if (opts?.accountId && arnAccount && arnAccount !== opts.accountId) return false;
  return true;
}

// An unresolved alias must not count as equal: that would hide an out-of-band swap to a
// customer-managed key.
const KMS_KEY_ARN_RE = /^arn:aws[a-z-]*:kms:[^:]*:\d*:key\//;
const keyIdOf = (s: string): string => s.slice(s.lastIndexOf('/') + 1);
export function managedKmsAliasVerdict(
  desired: unknown,
  actual: unknown,
  aliasTargets?: Record<string, string>
): 'match' | 'mismatch' | 'unresolved' | undefined {
  if (
    typeof desired !== 'string' ||
    typeof actual !== 'string' ||
    !desired.startsWith('alias/aws/') ||
    !KMS_KEY_ARN_RE.test(actual)
  )
    return undefined;
  const target = aliasTargets?.[desired];
  if (!target) return 'unresolved';
  return keyIdOf(actual) === keyIdOf(target) ? 'match' : 'mismatch';
}

// Some services strip a log-group ARN's trailing `:*` that CDK's logGroupArn includes.
const LOG_GROUP_ARN_RE = /^arn:aws[a-z-]*:logs:[^:]*:\d*:log-group:/;
const stripLogGroupWildcard = (s: string): string => (s.endsWith(':*') ? s.slice(0, -2) : s);
export function isLogGroupArnWildcardMatch(desired: unknown, actual: unknown): boolean {
  if (
    typeof desired !== 'string' ||
    typeof actual !== 'string' ||
    !LOG_GROUP_ARN_RE.test(desired) ||
    !LOG_GROUP_ARN_RE.test(actual)
  )
    return false;
  return stripLogGroupWildcard(desired) === stripLogGroupWildcard(actual);
}
