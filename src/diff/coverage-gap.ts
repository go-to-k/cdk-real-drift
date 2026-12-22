import type { Finding } from '../types.js';

/**
 * Only failed reads and failed comparison lookups count; write-only, not-echoed and masked
 * properties can never be read.
 */
export function isCoverageReadGap(f: Finding): boolean {
  return f.tier === 'readGap' && (f.readFailed === true || f.compareOnly === true);
}

export function isAcknowledgedGap(f: Finding): boolean {
  return f.acknowledgedBy !== undefined;
}

// Pre-deploy only: an undeployed resource is expected; match the exact note so other skips stay
// coverage gaps.
export function isPendingCreationSkip(f: Finding): boolean {
  return f.tier === 'skipped' && f.note === 'no physical id';
}

// Custom resources have no cloud-side model, so their skip must not fail --strict, or typical apps
// would always fail.
export function isCustomResourceSkip(f: Finding): boolean {
  return (
    f.tier === 'skipped' &&
    (f.resourceType === 'AWS::CloudFormation::CustomResource' ||
      f.resourceType.startsWith('Custom::'))
  );
}

/** Must stay in step with the --strict gate in check.ts hasCoverageGap. */
export function isStrictCoverageGapFinding(f: Finding, preDeploy = false): boolean {
  return (
    !isAcknowledgedGap(f) &&
    ((f.tier === 'skipped' &&
      !(preDeploy && isPendingCreationSkip(f)) &&
      !isCustomResourceSkip(f)) ||
      isCoverageReadGap(f))
  );
}
