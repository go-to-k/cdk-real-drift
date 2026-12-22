// Shared by live/declared and baseline compare so normalizer changes cause no false drift on old
// baselines; order must match classify.ts live side.
import { FREE_FORM_MAP_PARENTS, stripCcApiAwsManagedFields } from './cc-api-strip.js';
import {
  canonicalizeIdArraysDeep,
  canonicalizeIpv6CidrsDeep,
  canonicalizeTagListsDeep,
  normalizeWafByteMatchDeep,
  ORDER_SIGNIFICANT_ARRAY_KEYS,
  sortUnorderedObjectArray,
  stripAwsTagsDeep,
} from './noise.js';
import { normalizePoliciesDeep } from './policy-canonical.js';

// resourceType keeps order-significant arrays unsorted; revert writer must pass the same
// keepLogDeliverySids as classify so indexes match.
export function canonicalizeForCompare(
  v: unknown,
  resourceType?: string,
  keepLogDeliverySids?: ReadonlySet<string>
): unknown {
  const orderSig = resourceType ? ORDER_SIGNIFICANT_ARRAY_KEYS[resourceType] : undefined;
  const base = canonicalizeIpv6CidrsDeep(
    canonicalizeIdArraysDeep(
      canonicalizeTagListsDeep(normalizePoliciesDeep(v, keepLogDeliverySids), orderSig)
    )
  );
  // WAFv2 ByteMatchStatement search strings read back base64-encoded.
  return resourceType === 'AWS::WAFv2::WebACL' || resourceType === 'AWS::WAFv2::RuleGroup'
    ? normalizeWafByteMatchDeep(base)
    : base;
}

// Apply to both compare sides; only reorders, never merges or drops.
function sortObjectArraysDeep(v: unknown): unknown {
  if (Array.isArray(v)) return sortUnorderedObjectArray(v.map(sortObjectArraysDeep));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>))
      out[k] = sortObjectArraysDeep(val);
    return out;
  }
  return v;
}

// Stored baseline values are fragments rooted at path: a free-form-map segment means user keys
// must not be stripped as AWS-managed.
function seedFreeFormFromPath(path: string | undefined): boolean {
  if (!path) return false;
  const segments = path
    .replace(/\[([^\]]*)\]/g, '.$1')
    .split('.')
    .filter((s) => s.length > 0);
  return segments.some((s) => FREE_FORM_MAP_PARENTS.has(s));
}

export function canonicalizeBaselineForCompare(
  v: unknown,
  resourceType?: string,
  path?: string
): unknown {
  const freeFormSeed = seedFreeFormFromPath(path);
  const stripped = stripAwsTagsDeep(
    stripCcApiAwsManagedFields(v as Record<string, unknown>, freeFormSeed)
  );
  return sortObjectArraysDeep(canonicalizeForCompare(stripped, resourceType));
}
