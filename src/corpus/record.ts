// Recording sanitizes account ids but not resource or stack names: never commit cases from
// confidential stacks.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { UNRESOLVED } from '../normalize/intrinsic-resolver.js';
import type { DesiredResource, Finding, SchemaInfo } from '../types.js';

export const CORPUS_DIR_ENV = 'CDKRD_CORPUS_DIR';

// UNRESOLVED is a Symbol that JSON.stringify drops, so cases store this sentinel instead.
export const UNRESOLVED_SENTINEL = '__cdkrd_corpus_unresolved__';

function swapUnresolved(v: unknown, from: unknown, to: unknown): unknown {
  if (v === from) return to;
  if (Array.isArray(v)) return v.map((x) => swapUnresolved(x, from, to));
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swapUnresolved(x, from, to)]));
  return v;
}

export function encodeUnresolved<T>(v: T): T {
  return swapUnresolved(v, UNRESOLVED, UNRESOLVED_SENTINEL) as T;
}

export function decodeUnresolved<T>(v: T): T {
  return swapUnresolved(v, UNRESOLVED_SENTINEL, UNRESOLVED) as T;
}

export interface CorpusCase {
  corpusVersion: 1;
  description?: string;
  resource: {
    logicalId: string;
    resourceType: string;
    physicalId?: string;
    constructPath?: string;
    declared: Record<string, unknown>;
    siblingPolicyNames?: string[] | 'unresolved';
  };
  liveRaw: Record<string, unknown>;
  schema: {
    readOnly: string[];
    writeOnly: string[];
    createOnly: string[];
    readOnlyPaths: string[];
    writeOnlyPaths: string[];
    createOnlyPaths: string[];
    defaults: Record<string, unknown>;
    defaultPaths: Record<string, unknown>;
    unorderedScalarPaths?: string[];
    unorderedObjectArrayPaths?: string[];
    freeFormMapPaths?: string[];
  };
  opts: {
    accountId: string;
    region: string;
    kmsAliasTargets: Record<string, string>;
    oaiCanonicalIds: Record<string, string>;
    stackTags?: Record<string, string>;
    siblingSgRules?: Record<string, { ingress: unknown[]; egress: unknown[] }>;
    bucketNotificationManaged?: string[];
    siblingEipAssociations?: string[];
    siblingSubnetCidrBlocks?: string[];
    siblingTargetGroupRegistrars?: string[];
    ecsBgGovernedListenerRules?: Record<string, string[]>;
    clusterEchoModel?: Record<string, Record<string, unknown>>;
    rdsOptionSettingDefaults?: Record<string, Record<string, Record<string, string | null>>>;
    siblingListenerPorts?: Record<string, number>;
    accountDefaults?: {
      dmsAllocatedStorageDefaults?: Record<string, number>;
      ebsEncryptionByDefault?: boolean;
    };
    supplementReadGapPaths?: string[];
    siblingClientVpnEndpointVpcs?: Record<string, string | null>;
    siblingCloudFrontCdPolicyIds?: Record<string, string | null>;
    siblingRdsSourceModels?: Record<string, Record<string, unknown>>;
    ebSgNamesById?: Record<string, string>;
  };
  expected: Finding[];
}

export function sanitizeAccountId<T>(value: T, accountId: string): T {
  if (!accountId) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v.split(accountId).join('111111111111');
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

export function buildCorpusCase(
  resource: DesiredResource,
  liveRaw: Record<string, unknown>,
  schema: SchemaInfo,
  opts: {
    accountId: string;
    region: string;
    kmsAliasTargets: Record<string, string>;
    oaiCanonicalIds: Record<string, string>;
    stackTags?: Record<string, string>;
    siblingSgRules?: Record<string, { ingress: unknown[]; egress: unknown[] }>;
    bucketNotificationManaged?: Set<string>;
    siblingEipAssociations?: Set<string>;
    siblingSubnetCidrBlocks?: Set<string>;
    siblingTargetGroupRegistrars?: Set<string>;
    ecsBgGovernedListenerRules?: Record<string, string[]>;
    clusterEchoModel?: Record<string, Record<string, unknown>>;
    rdsOptionSettingDefaults?: Record<string, Record<string, Record<string, string | null>>>;
    siblingListenerPorts?: Record<string, number>;
    accountDefaults?: {
      dmsAllocatedStorageDefaults?: Record<string, number>;
      ebsEncryptionByDefault?: boolean;
    };
    supplementReadGapPaths?: string[] | undefined;
    siblingClientVpnEndpointVpcs?: Record<string, string | null>;
    siblingCloudFrontCdPolicyIds?: Record<string, string | null>;
    siblingRdsSourceModels?: Record<string, Record<string, unknown>>;
    ebSgNamesById?: Record<string, string> | undefined;
  },
  findings: Finding[]
): CorpusCase {
  const sgSibling =
    resource.resourceType === 'AWS::EC2::SecurityGroup' && resource.physicalId
      ? opts.siblingSgRules?.[resource.physicalId]
      : undefined;
  const bucketNotif =
    resource.physicalId && opts.bucketNotificationManaged?.has(resource.physicalId)
      ? [resource.physicalId]
      : undefined;
  const eipSiblingId =
    resource.physicalId && opts.siblingEipAssociations?.has(resource.physicalId)
      ? resource.physicalId
      : opts.siblingEipAssociations?.has(resource.logicalId)
        ? resource.logicalId
        : undefined;
  const tgRegistrarId =
    resource.physicalId && opts.siblingTargetGroupRegistrars?.has(resource.physicalId)
      ? resource.physicalId
      : opts.siblingTargetGroupRegistrars?.has(resource.logicalId)
        ? resource.logicalId
        : undefined;
  const bgRuleKey =
    resource.resourceType === 'AWS::ElasticLoadBalancingV2::ListenerRule'
      ? opts.ecsBgGovernedListenerRules?.[resource.logicalId] !== undefined
        ? resource.logicalId
        : resource.physicalId && opts.ecsBgGovernedListenerRules?.[resource.physicalId]
          ? resource.physicalId
          : undefined
      : undefined;
  const subnetSiblingId =
    resource.physicalId && opts.siblingSubnetCidrBlocks?.has(resource.physicalId)
      ? resource.physicalId
      : opts.siblingSubnetCidrBlocks?.has(resource.logicalId)
        ? resource.logicalId
        : undefined;
  const echoModel =
    resource.physicalId && opts.clusterEchoModel?.[resource.physicalId]
      ? opts.clusterEchoModel[resource.physicalId]
      : undefined;
  const rdsOptCatalog =
    resource.physicalId && opts.rdsOptionSettingDefaults?.[resource.physicalId]
      ? opts.rdsOptionSettingDefaults[resource.physicalId]
      : undefined;
  const listenerArn =
    resource.resourceType === 'AWS::GlobalAccelerator::EndpointGroup'
      ? (resource.declared as Record<string, unknown>)?.ListenerArn
      : undefined;
  const gaListenerPort =
    typeof listenerArn === 'string' && opts.siblingListenerPorts?.[listenerArn] !== undefined
      ? { [listenerArn]: opts.siblingListenerPorts[listenerArn] }
      : undefined;
  const dmsClass =
    resource.resourceType === 'AWS::DMS::ReplicationInstance'
      ? (resource.declared as Record<string, unknown>)?.ReplicationInstanceClass
      : undefined;
  const dmsStorageDefault =
    typeof dmsClass === 'string' &&
    opts.accountDefaults?.dmsAllocatedStorageDefaults?.[dmsClass] !== undefined
      ? {
          dmsAllocatedStorageDefaults: {
            [dmsClass]: opts.accountDefaults.dmsAllocatedStorageDefaults[dmsClass],
          },
        }
      : undefined;
  const ebsEncDefault =
    resource.resourceType === 'AWS::EC2::Volume' &&
    opts.accountDefaults?.ebsEncryptionByDefault !== undefined
      ? { ebsEncryptionByDefault: opts.accountDefaults.ebsEncryptionByDefault }
      : undefined;
  // A `null` entry is meaningful (VPC not derivable, fail-open fold): carry the key even when the
  // value is null.
  const cvpnVpcMap = opts.siblingClientVpnEndpointVpcs;
  const cvpnVpcKey =
    resource.resourceType !== 'AWS::EC2::ClientVpnEndpoint' || cvpnVpcMap === undefined
      ? undefined
      : resource.logicalId in cvpnVpcMap
        ? resource.logicalId
        : resource.physicalId !== undefined && resource.physicalId in cvpnVpcMap
          ? resource.physicalId
          : undefined;
  const cfCdMap = opts.siblingCloudFrontCdPolicyIds;
  const cfCdKey =
    resource.resourceType !== 'AWS::CloudFront::Distribution' || cfCdMap === undefined
      ? undefined
      : resource.logicalId in cfCdMap
        ? resource.logicalId
        : resource.physicalId !== undefined && resource.physicalId in cfCdMap
          ? resource.physicalId
          : undefined;
  const rdsSrcMap = opts.siblingRdsSourceModels;
  const rdsSrcKey =
    resource.resourceType === 'AWS::RDS::DBInstance' && rdsSrcMap !== undefined
      ? (() => {
          const srcId = (resource.declared as Record<string, unknown> | undefined)?.[
            'SourceDBInstanceIdentifier'
          ];
          return typeof srcId === 'string' && srcId in rdsSrcMap ? srcId : undefined;
        })()
      : undefined;
  const c: CorpusCase = {
    corpusVersion: 1,
    resource: {
      logicalId: resource.logicalId,
      resourceType: resource.resourceType,
      ...(resource.physicalId !== undefined && { physicalId: resource.physicalId }),
      ...(resource.constructPath !== undefined && { constructPath: resource.constructPath }),
      declared: encodeUnresolved(resource.declared),
      ...(resource.siblingPolicyNames !== undefined && {
        siblingPolicyNames: resource.siblingPolicyNames,
      }),
    },
    liveRaw,
    schema: {
      readOnly: [...schema.readOnly].sort(),
      writeOnly: [...schema.writeOnly].sort(),
      createOnly: [...schema.createOnly].sort(),
      readOnlyPaths: [...schema.readOnlyPaths].sort(),
      writeOnlyPaths: [...schema.writeOnlyPaths].sort(),
      createOnlyPaths: [...schema.createOnlyPaths].sort(),
      defaults: schema.defaults,
      defaultPaths: schema.defaultPaths,
      unorderedScalarPaths: [...(schema.unorderedScalarPaths ?? [])].sort(),
      unorderedObjectArrayPaths: [...(schema.unorderedObjectArrayPaths ?? [])].sort(),
      freeFormMapPaths: [...(schema.freeFormMapPaths ?? [])].sort(),
    },
    opts: {
      accountId: opts.accountId,
      region: opts.region,
      kmsAliasTargets: opts.kmsAliasTargets,
      oaiCanonicalIds: opts.oaiCanonicalIds,
      ...(Object.keys(opts.stackTags ?? {}).length > 0 &&
      (Array.isArray(liveRaw.Tags) || Array.isArray(liveRaw.TagSpecifications))
        ? { stackTags: opts.stackTags }
        : {}),
      ...(sgSibling && resource.physicalId
        ? { siblingSgRules: { [resource.physicalId]: sgSibling } }
        : {}),
      ...(bucketNotif ? { bucketNotificationManaged: bucketNotif } : {}),
      ...(eipSiblingId ? { siblingEipAssociations: [eipSiblingId] } : {}),
      ...(subnetSiblingId ? { siblingSubnetCidrBlocks: [subnetSiblingId] } : {}),
      ...(tgRegistrarId ? { siblingTargetGroupRegistrars: [tgRegistrarId] } : {}),
      ...(bgRuleKey !== undefined && opts.ecsBgGovernedListenerRules?.[bgRuleKey]
        ? {
            ecsBgGovernedListenerRules: {
              [bgRuleKey]: opts.ecsBgGovernedListenerRules[bgRuleKey],
            },
          }
        : {}),
      ...(echoModel && resource.physicalId
        ? { clusterEchoModel: { [resource.physicalId]: echoModel } }
        : {}),
      ...(rdsOptCatalog && resource.physicalId
        ? { rdsOptionSettingDefaults: { [resource.physicalId]: rdsOptCatalog } }
        : {}),
      ...(gaListenerPort ? { siblingListenerPorts: gaListenerPort } : {}),
      ...(opts.supplementReadGapPaths && opts.supplementReadGapPaths.length > 0
        ? { supplementReadGapPaths: [...opts.supplementReadGapPaths] }
        : {}),
      ...(dmsStorageDefault || ebsEncDefault
        ? { accountDefaults: { ...(dmsStorageDefault ?? {}), ...(ebsEncDefault ?? {}) } }
        : {}),
      ...(cvpnVpcKey !== undefined && cvpnVpcMap !== undefined
        ? { siblingClientVpnEndpointVpcs: { [cvpnVpcKey]: cvpnVpcMap[cvpnVpcKey] ?? null } }
        : {}),
      ...(cfCdKey !== undefined && cfCdMap !== undefined
        ? { siblingCloudFrontCdPolicyIds: { [cfCdKey]: cfCdMap[cfCdKey] ?? null } }
        : {}),
      ...(rdsSrcKey !== undefined && rdsSrcMap !== undefined && rdsSrcMap[rdsSrcKey]
        ? { siblingRdsSourceModels: { [rdsSrcKey]: rdsSrcMap[rdsSrcKey] } }
        : {}),
      ...(resource.resourceType === 'AWS::ElasticBeanstalk::Environment' &&
      opts.ebSgNamesById &&
      Object.keys(opts.ebSgNamesById).length > 0
        ? { ebSgNamesById: opts.ebSgNamesById }
        : {}),
    },
    expected: findings,
  };
  return sanitizeAccountId(c, opts.accountId);
}

export function reviveSchema(s: CorpusCase['schema']): SchemaInfo {
  return {
    readOnly: new Set(s.readOnly),
    writeOnly: new Set(s.writeOnly),
    createOnly: new Set(s.createOnly),
    readOnlyPaths: [...s.readOnlyPaths],
    writeOnlyPaths: [...s.writeOnlyPaths],
    createOnlyPaths: [...s.createOnlyPaths],
    defaults: s.defaults,
    defaultPaths: s.defaultPaths ?? {},
    unorderedScalarPaths: s.unorderedScalarPaths ?? [],
    unorderedObjectArrayPaths: s.unorderedObjectArrayPaths ?? [],
    freeFormMapPaths: s.freeFormMapPaths ?? [],
  };
}

export function reviveOpts(o: CorpusCase['opts']): Omit<
  CorpusCase['opts'],
  | 'bucketNotificationManaged'
  | 'siblingEipAssociations'
  | 'siblingSubnetCidrBlocks'
  | 'siblingTargetGroupRegistrars'
> & {
  bucketNotificationManaged?: Set<string>;
  siblingEipAssociations?: Set<string>;
  siblingSubnetCidrBlocks?: Set<string>;
  siblingTargetGroupRegistrars?: Set<string>;
} {
  const {
    bucketNotificationManaged,
    siblingEipAssociations,
    siblingSubnetCidrBlocks,
    siblingTargetGroupRegistrars,
    ...rest
  } = o;
  return {
    ...rest,
    ...(bucketNotificationManaged
      ? { bucketNotificationManaged: new Set(bucketNotificationManaged) }
      : {}),
    ...(siblingEipAssociations ? { siblingEipAssociations: new Set(siblingEipAssociations) } : {}),
    ...(siblingSubnetCidrBlocks
      ? { siblingSubnetCidrBlocks: new Set(siblingSubnetCidrBlocks) }
      : {}),
    ...(siblingTargetGroupRegistrars
      ? { siblingTargetGroupRegistrars: new Set(siblingTargetGroupRegistrars) }
      : {}),
  };
}

export function corpusFileName(resourceType: string, logicalId: string): string {
  return `${resourceType.replace(/::/g, '__')}.${logicalId}.json`;
}

export async function recordCorpusCase(dir: string, c: CorpusCase): Promise<string> {
  await mkdir(dir, { recursive: true });
  const p = join(dir, corpusFileName(c.resource.resourceType, c.resource.logicalId));
  await writeFile(p, JSON.stringify(c, null, 2) + '\n', 'utf8');
  return p;
}
