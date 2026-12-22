// Declared drift reverts to desired; undeclared to the baseline, else REMOVE. UNRECORDED values
// need --remove-unrecorded.
import type { BaselineFile } from '../baseline/baseline-file.js';
import { withinStackPath } from '../construct-path.js';
import { partitionForRegion } from '../desired/template-adapter.js';
import {
  ELB_ATTRIBUTE_BAGS,
  elbAttributeDefaultsFor,
  GETTEMPLATE_MASK_NOTE,
} from '../diff/classify.js';
import { TAG_PROPERTY_NAMES } from '../normalize/cc-api-strip.js';
import {
  ecsDaemonDerivedDeploymentConfiguration,
  ecsDaemonDerivedMaximumPercent,
  ecsDaemonDerivedMinimumHealthyPercent,
  elbTargetGroupDerivedHealthCheckPort,
  elbTargetGroupDerivedHealthCheckProtocol,
  logsDeliveryDerivedRetention,
  isRdsExpressCluster,
  RDS_CLUSTER_NETWORKING_PATHS,
  rdsClusterDerivedNetworkingDefaults,
  rdsReplicaDerivedBackupRetention,
  route53HealthCheckDerivedPort,
} from '../normalize/derived-defaults.js';
import { hasUnresolved, UNRESOLVED } from '../normalize/intrinsic-resolver.js';
import {
  awsManagedTags,
  CONTEXT_ARN_DEFAULTS,
  isCfnTemplateNonAsciiMask,
  JSON_STRING_PROPS,
  KNOWN_DEFAULT_PATHS,
  KNOWN_DEFAULTS,
} from '../normalize/noise.js';
import { SDK_OVERRIDES } from '../read/overrides.js';
import type { Finding, SchemaInfo } from '../types.js';
import {
  SDK_DELETERS,
  SDK_GROUP_WRITERS,
  SDK_NESTED_WRITERS,
  SDK_PROP_WRITERS,
  SDK_REBUILD_WRITER_TYPES,
  SDK_WRITERS,
} from './writers.js';

// writeOnly paths that are compared but that Cloud Control cannot sub-path patch and no SDK writer
// covers.
const WRITEONLY_NESTED_NO_CC_REVERT: Record<string, readonly string[]> = {};

// Computed integrity signals, not real AWS properties: there is no write target to revert them.
const SYNTHETIC_READ_SIGNAL_PATHS: Record<string, readonly string[]> = {
  'AWS::ElasticLoadBalancingV2::TrustStore': ['CaCertificatesBundleSha256'],
  'AWS::Lambda::Function': ['CodeSha256'],
  'AWS::Glue::Job': ['ScriptSha256'],
};

// Re-sending these write-only props is a side-effectful write: patching Lambda Code redeploys and
// changes CodeSha256.
const WRITEONLY_REINCLUDE_SKIP: Record<string, readonly string[]> = {
  'AWS::Lambda::Function': ['Code'],
};

// SDK-readable but dropped by CC update: re-include the LIVE value, or the declared one if a
// selected sdk item reverts the prop. Never add a create-only prop.
const WRITEONLY_REINCLUDE_OVERRIDE_READABLE: Record<string, readonly string[]> = {
  'AWS::ECS::Service': ['VolumeConfigurations'],
};

// A selected sdk item's props must be re-included with the DECLARED value: apply order is
// unguaranteed. Pass the post-selection plan.
export function sdkRevertedOverrideReadablePaths(
  items: readonly { logicalId: string; kind: string; ops: readonly PatchOp[] }[],
  logicalId: string,
  resourceType: string
): Set<string> {
  const out = new Set<string>();
  for (const path of WRITEONLY_REINCLUDE_OVERRIDE_READABLE[resourceType] ?? []) {
    const ptr = toPointer(path);
    const hit = items.some(
      (i) =>
        i.kind === 'sdk' &&
        i.logicalId === logicalId &&
        i.ops.some((o) => o.path === ptr || o.path.startsWith(`${ptr}/`))
    );
    if (hit) out.add(path);
  }
  return out;
}

// Types whose SDK override only works around a CC read quirk; CC UpdateResource works for them.
const CC_REVERTABLE_DESPITE_READ_OVERRIDE = new Set<string>([
  'AWS::Scheduler::Schedule',
  'AWS::Cognito::IdentityPool',
  'AWS::EC2::EIP',
]);

// Providers keep these when omitted (or reject `remove`), so write the default. Every UserPool
// KNOWN_DEFAULTS fold needs an entry.
export const REVERT_SET_DEFAULT_PATHS = new Set<string>([
  'AWS::ElastiCache::ServerlessCache\0Description',
  'AWS::EC2::CapacityReservation\0InstanceMatchCriteria',
  // Writing EndDateType=unlimited is rejected while the model still carries EndDate, so the same
  // patch must also remove EndDate.
  'AWS::EC2::CapacityReservation\0EndDateType',
  'AWS::CodeDeploy::DeploymentGroup\0DeploymentConfigName',
  'AWS::CodeDeploy::DeploymentGroup\0DeploymentStyle',
  'AWS::CodeDeploy::DeploymentGroup\0LoadBalancerInfo',
  'AWS::DLM::LifecyclePolicy\0RetainInterval',
  'AWS::DLM::LifecyclePolicy\0CreateInterval',
  'AWS::IAM::Role\0MaxSessionDuration',
  'AWS::IAM::Role\0Description',
  'AWS::Lambda::Alias\0Description',
  'AWS::Cognito::IdentityPool\0AllowClassicFlow',
  'AWS::Transfer::Server\0SecurityPolicyName',
  'AWS::Transfer::Server\0IpAddressType',
  'AWS::Transfer::Server\0ProtocolDetails',
  'AWS::Transfer::Server\0S3StorageOptions',
  'AWS::AppRunner::Service\0HealthCheckConfiguration',
  'AWS::AppRunner::Service\0NetworkConfiguration',
  'AWS::Location::Tracker\0PositionFiltering',
  'AWS::Location::Tracker\0PricingPlan',
  'AWS::Location::PlaceIndex\0DataSourceConfiguration',
  'AWS::Location::PlaceIndex\0PricingPlan',
  'AWS::Events::ApiDestination\0InvocationRateLimitPerSecond',
  'AWS::Cognito::UserPool\0DeletionProtection',
  'AWS::Cognito::UserPool\0MfaConfiguration',
  'AWS::Cognito::UserPool\0UserPoolTier',
  'AWS::Cognito::UserPool\0Policies',
  'AWS::Cognito::UserPool\0VerificationMessageTemplate',
  'AWS::Cognito::UserPool\0AccountRecoverySetting',
  'AWS::Cognito::UserPool\0EmailConfiguration',
  'AWS::Cognito::UserPool\0KeyConfiguration',
  'AWS::Cognito::UserPool\0IssuerConfiguration',
  'AWS::Cognito::UserPool\0WebAuthnFactorConfiguration',
  'AWS::SNS::Subscription\0FilterPolicyScope',
  'AWS::InternetMonitor::Monitor\0Status',
  'AWS::ECR::Repository\0ImageTagMutability',
  'AWS::ECR::Repository\0ImageScanningConfiguration',
  'AWS::SQS::Queue\0MaximumMessageSize',
  'AWS::SQS::Queue\0SqsManagedSseEnabled',
  'AWS::StepFunctions::StateMachine\0LoggingConfiguration',
  'AWS::ApiGateway::RestApi\0DisableExecuteApiEndpoint',
  'AWS::Cognito::UserPoolClient\0RefreshTokenValidity',
  'AWS::Cognito::UserPoolClient\0EnableTokenRevocation',
  'AWS::Cognito::UserPoolClient\0AuthSessionValidity',
  'AWS::RUM::AppMonitor\0CustomEvents',
  'AWS::RUM::AppMonitor\0AppMonitorConfiguration',
  'AWS::GuardDuty::Filter\0Action',
  'AWS::GuardDuty::ThreatEntitySet\0ExpectedBucketOwner',
  'AWS::GuardDuty::TrustedEntitySet\0ExpectedBucketOwner',
  'AWS::ServiceCatalog::TagOption\0Active',
  'AWS::VpcLattice::ResourceConfiguration\0AllowAssociationToSharableServiceNetwork',
  'AWS::Backup::RestoreTestingPlan\0StartWindowHours',
  'AWS::Backup::RestoreTestingPlan\0ScheduleExpressionTimezone',
  'AWS::EC2::TransitGatewayAttachment\0Options',
  'AWS::Lambda::Url\0InvokeMode',
  'AWS::RolesAnywhere::Profile\0DurationSeconds',
  'AWS::RolesAnywhere::Profile\0AttributeMappings',
  'AWS::EC2::Subnet\0AssignIpv6AddressOnCreation',
  'AWS::EC2::Subnet\0PrivateDnsNameOptionsOnLaunch',
  'AWS::EC2::Subnet\0EnableDns64',
  'AWS::EC2::VPC\0EnableDnsSupport',
  'AWS::EC2::NetworkInterface\0SourceDestCheck',
  'AWS::EC2::Instance\0SourceDestCheck',
  'AWS::EC2::Instance\0InstanceInitiatedShutdownBehavior',
  'AWS::EC2::Instance\0MetadataOptions',
  'AWS::EC2::ClientVpnEndpoint\0VpnPort',
  'AWS::EC2::ClientVpnEndpoint\0DisconnectOnSessionTimeout',
  'AWS::EC2::ClientVpnEndpoint\0SessionTimeoutHours',
  'AWS::EC2::ClientVpnEndpoint\0SplitTunnel',
  'AWS::DocDB::DBCluster\0Port',
  'AWS::DocDB::DBCluster\0BackupRetentionPeriod',
  'AWS::DocDB::DBCluster\0DeletionProtection',
  'AWS::DocDB::DBInstance\0CACertificateIdentifier',
  'AWS::OpenSearchService::Domain\0SnapshotOptions',
  'AWS::OpenSearchService::Domain\0AdvancedOptions',
  'AWS::OpenSearchService::Domain\0IPAddressType',
  'AWS::OpenSearchService::Domain\0DeploymentStrategyOptions',
  'AWS::EKS::Cluster\0ResourcesVpcConfig.EndpointPrivateAccess',
  'AWS::RDS::DBInstance\0AutoMinorVersionUpgrade',
  'AWS::RDS::DBInstance\0BackupRetentionPeriod',
  'AWS::RDS::DBInstance\0MultiAZ',
  'AWS::RDS::DBInstance\0EnablePerformanceInsights',
  'AWS::RDS::DBInstance\0MonitoringInterval',
  'AWS::RDS::DBInstance\0CopyTagsToSnapshot',
  'AWS::RDS::DBInstance\0CACertificateIdentifier',
  'AWS::EC2::Volume\0VolumeType',
  'AWS::RDS::DBCluster\0AutoMinorVersionUpgrade',
  'AWS::Neptune::DBInstance\0AutoMinorVersionUpgrade',
  'AWS::ElastiCache::CacheCluster\0AutoMinorVersionUpgrade',
  'AWS::ElastiCache::ReplicationGroup\0AutoMinorVersionUpgrade',
  'AWS::MemoryDB::Cluster\0AutoMinorVersionUpgrade',
  'AWS::Redshift::Cluster\0AllowVersionUpgrade',
  'AWS::DAX::ParameterGroup\0ParameterNameValues',
  'AWS::ApiGatewayV2::IntegrationResponse\0TemplateSelectionExpression',
  'AWS::ApiGatewayV2::RouteResponse\0ModelSelectionExpression',
  'AWS::ApiGatewayV2::Api\0DisableExecuteApiEndpoint',
  'AWS::ApiGatewayV2::Route\0AuthorizationType',
  'AWS::Kinesis::Stream\0RetentionPeriodHours',
  'AWS::ECS::Cluster\0ClusterSettings',
  // CC ignores even an explicit `add` here, so it must route to the SDK writer.
  'AWS::CloudWatch::CompositeAlarm\0ActionsEnabled',
  'AWS::ApiGateway::RestApi\0ApiKeySourceType',
  'AWS::Glue::Crawler\0SchemaChangePolicy',
  'AWS::CodeBuild::Project\0TimeoutInMinutes',
  'AWS::CodeBuild::Project\0QueuedTimeoutInMinutes',
  'AWS::MediaConvert::Queue\0Status',
]);

// Fallback set-default values for paths that KNOWN_DEFAULTS does not carry.
const REVERT_SET_DEFAULT_VALUES: Record<string, unknown> = {
  'AWS::EC2::Subnet\0EnableDns64': false,
  'AWS::EC2::ClientVpnEndpoint\0SplitTunnel': false,
  'AWS::DocDB::DBCluster\0DeletionProtection': false,
  'AWS::EKS::Cluster\0ResourcesVpcConfig.EndpointPrivateAccess': false,
  'AWS::ApiGatewayV2::IntegrationResponse\0TemplateSelectionExpression': '',
  'AWS::ApiGatewayV2::RouteResponse\0ModelSelectionExpression': '',
  'AWS::CodeDeploy::DeploymentGroup\0LoadBalancerInfo': { TargetGroupInfoList: [] },
};

/**
 * Set-default pins whose AWS default moves over time: a stale one is written and still reads
 * CLEAN. Re-verify quarterly against live AWS.
 */
export interface MovingRevertPin {
  value: unknown;
  lastVerified: string;
  moveAxis: string;
}
export const MOVING_REVERT_PINS: Record<string, MovingRevertPin> = {
  'AWS::Transfer::Server\0SecurityPolicyName': {
    value: 'TransferSecurityPolicy-2018-11',
    lastVerified: '2026-07-07',
    moveAxis:
      'AWS ships newer named TLS policies (2020-06 … 2024-01) and pushes TLS 1.2+ floors; a create-default bump would make revert write a TLS 1.0/1.1-era policy — a security downgrade.',
  },
  'AWS::Cognito::UserPool\0UserPoolTier': {
    value: 'ESSENTIALS',
    lastVerified: '2026-07-10',
    moveAxis:
      'AWS repriced/renamed the pool feature plans once already (advanced-security → feature plans, Nov 2024); a rename/re-default makes revert write a stale billing tier.',
  },
  'AWS::DocDB::DBInstance\0CACertificateIdentifier': {
    value: 'rds-ca-rsa2048-g1',
    lastVerified: '2026-07-10',
    moveAxis:
      'RDS/DocDB rotate the default server CA on a published schedule; a bump makes revert write a superseded CA identifier (reboots the instance onto an old cert).',
  },
  'AWS::RDS::DBInstance\0CACertificateIdentifier': {
    value: 'rds-ca-rsa2048-g1',
    lastVerified: '2026-07-14',
    moveAxis:
      'RDS rotates the default server CA on a published schedule; a bump makes revert write a superseded CA identifier (reboots the instance onto an old cert). Live-confirmed rds-ca-rsa2048-g1 is the fresh-instance default (us-east-1, 2026-07-14).',
  },
};

/** Detect by path shape, not only f.nested: a removed baseline value is rebuilt without the flag. */
export function isNestedUndeclared(f: Finding): boolean {
  return (
    f.tier === 'undeclared' && (Boolean(f.nested) || f.path.includes('.') || f.path.includes('['))
  );
}

/** Dotted paths are valid JSON pointers; bracketed array elements are not, so CC cannot patch them. */
export function isUnrevertableNested(f: Finding): boolean {
  return isNestedUndeclared(f) && f.path.includes('[');
}

export function elbAttributeBagElementOf(
  f: Pick<Finding, 'resourceType' | 'path'>
): { prop: string; key: string } | undefined {
  const bag = ELB_ATTRIBUTE_BAGS[f.resourceType];
  if (!bag || !f.path.startsWith(`${bag}[`) || !f.path.endsWith(']')) return undefined;
  const key = f.path.slice(bag.length + 1, -1);
  return key ? { prop: bag, key } : undefined;
}

export function isManagedPolicyAttachmentMember(f: Finding): boolean {
  return (
    f.tier === 'undeclared' &&
    f.resourceType === 'AWS::IAM::ManagedPolicy' &&
    /^(Roles|Users|Groups)\[.+\]$/.test(f.path)
  );
}

export function isNestedSdkWritable(f: Finding): boolean {
  return SDK_NESTED_WRITERS[f.resourceType]?.match(f.path) ?? false;
}

export interface PatchOp {
  op: 'add' | 'remove';
  path: string;
  value?: unknown;
  // Normalized live value, for per-entry SDK writers. Cloud Control gets it only as the fallback
  // `test` value of an indexed path.
  prior?: unknown;
  attributeKey?: string;
  // CC patch plumbing, not user intent: never a selectable row and never sent without a real op.
  contract?: boolean;
  // A contract op that is a real AWS write, so the plan must list it.
  listed?: boolean;
  // The group trigger op's full path set; the writer refuses a partial one.
  atomicPaths?: string[];
  human: string;
}

export function isContractOp(op: PatchOp): boolean {
  return op.contract === true;
}

export interface RevertItem {
  logicalId: string;
  displayId: string;
  resourceType: string;
  physicalId: string;
  kind: 'cc' | 'sdk' | 'delete';
  ops: PatchOp[];
  // Raw pre-normalize live model: CC evaluates `test` ops against it.
  liveRaw?: Record<string, unknown>;
}

export interface NotRevertable {
  displayId: string;
  resourceType: string;
  path: string;
  reason: string;
}

export function maskReadGapKeysOf(findings: readonly Finding[]): Set<string> {
  const keys = new Set<string>();
  for (const f of findings) {
    if (f.tier === 'readGap' && f.note === GETTEMPLATE_MASK_NOTE) {
      keys.add(`${f.logicalId}\0${f.path}`);
    }
  }
  return keys;
}

// Writing back a GetTemplate `?`-masked desired value would corrupt live non-ASCII text.
export function hasGetTemplateMaskedLeaf(desired: unknown, live: unknown): boolean {
  if (typeof desired === 'string' && typeof live === 'string') {
    if (isCfnTemplateNonAsciiMask(desired, live)) return true;
    try {
      return hasGetTemplateMaskedLeaf(JSON.parse(desired), JSON.parse(live));
    } catch {
      return false;
    }
  }
  if (Array.isArray(desired) && Array.isArray(live)) {
    const n = Math.min(desired.length, live.length);
    for (let i = 0; i < n; i++) if (hasGetTemplateMaskedLeaf(desired[i], live[i])) return true;
    return false;
  }
  if (
    typeof desired === 'object' &&
    desired !== null &&
    typeof live === 'object' &&
    live !== null &&
    !Array.isArray(desired) &&
    !Array.isArray(live)
  ) {
    for (const key of Object.keys(desired as Record<string, unknown>)) {
      if (!Object.hasOwn(live, key)) continue;
      if (
        hasGetTemplateMaskedLeaf(
          (desired as Record<string, unknown>)[key],
          (live as Record<string, unknown>)[key]
        )
      )
        return true;
    }
    return false;
  }
  return false;
}

export interface RevertPlan {
  items: RevertItem[];
  notRevertable: NotRevertable[];
}

// Strip `[null]` husks that fail CC validation. Removes must be in descending document order so
// array indices do not shift.
function nullHuskRemovalOps(model: Record<string, unknown>): PatchOp[] {
  const ops: PatchOp[] = [];
  const walk = (value: unknown, pointer: string): void => {
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every((v) => v === null || v === undefined)) {
        if (pointer !== '')
          ops.push({
            op: 'remove',
            path: pointer,
            contract: true,
            human: `strip null array husk at ${pointer}`,
          });
        return;
      }
      value.forEach((v, i) => walk(v, `${pointer}/${i}`));
    } else if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value as Record<string, unknown>))
        walk(v, `${pointer}/${k.replace(/~/g, '~0').replace(/\//g, '~1')}`);
    }
  };
  walk(model, '');
  ops.sort((a, b) => compareDocOrderDescending(a.path, b.path));
  return ops;
}

// GuardDuty rejects any patch carrying both DataSources and Features, or both
// EKS_RUNTIME_MONITORING and RUNTIME_MONITORING.
const GUARDDUTY_DS_FEATURE_BLOCKS: readonly { block: string; feature: string }[] = [
  { block: 'S3Logs', feature: 'S3_DATA_EVENTS' },
  { block: 'Kubernetes', feature: 'EKS_AUDIT_LOGS' },
  { block: 'MalwareProtection', feature: 'EBS_MALWARE_PROTECTION' },
];

function firstBooleanLeaf(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const x of Object.values(v as Record<string, unknown>)) {
      const b = firstBooleanLeaf(x);
      if (b !== undefined) return b;
    }
  }
  return undefined;
}

export function applyGuardDutyDetectorPatchShape(
  item: RevertItem,
  live: Record<string, unknown>
): void {
  const features = Array.isArray(live.Features)
    ? (live.Features as { Name?: unknown; Status?: unknown }[])
    : [];
  const featureIdx = (name: string) => features.findIndex((f) => f && f.Name === name);

  const ops: PatchOp[] = [];
  for (const op of item.ops) {
    if (!op.path.startsWith('/DataSources')) {
      ops.push(op);
      continue;
    }
    const seg = op.path.split('/')[2];
    const blocks = seg
      ? GUARDDUTY_DS_FEATURE_BLOCKS.filter((b) => b.block === seg)
      : GUARDDUTY_DS_FEATURE_BLOCKS;
    const translated: PatchOp[] = [];
    for (const b of blocks) {
      const sub = seg ? op.value : (op.value as Record<string, unknown> | undefined)?.[b.block];
      const enabled = op.op === 'remove' ? true : firstBooleanLeaf(sub);
      const idx = featureIdx(b.feature);
      if (enabled === undefined || idx < 0) continue;
      translated.push({
        op: 'add',
        path: `/Features/${idx}/Status`,
        value: enabled ? 'ENABLED' : 'DISABLED',
        prior: op.prior,
        human: `${b.feature} -> ${enabled ? 'ENABLED' : 'DISABLED'} (translated from ${op.path}, #1752)`,
      });
    }
    ops.push(...(translated.length > 0 ? translated : [op]));
  }

  // Must run after the translated Status writes (ops apply in order).
  if (live.DataSources !== undefined && !ops.some((o) => o.path === '/DataSources')) {
    ops.push({
      op: 'remove',
      path: '/DataSources',
      contract: true,
      human: 'DataSources -> remove from the write model (Features projection, #1752)',
    });
  }

  // Keep LAST so no earlier /Features/<i> op sees a shifted index.
  const eksIdx = featureIdx('EKS_RUNTIME_MONITORING');
  if (eksIdx >= 0 && featureIdx('RUNTIME_MONITORING') >= 0) {
    ops.push({
      op: 'remove',
      path: `/Features/${eksIdx}`,
      contract: true,
      human: 'EKS_RUNTIME_MONITORING -> remove (deprecated alias of RUNTIME_MONITORING, #1752)',
    });
  }

  item.ops = ops;
}

function compareDocOrderDescending(a: string, b: string): number {
  const as = a.split('/').slice(1);
  const bs = b.split('/').slice(1);
  const n = Math.min(as.length, bs.length);
  for (let i = 0; i < n; i++) {
    if (as[i] === bs[i]) continue;
    const ai = Number(as[i]);
    const bi = Number(bs[i]);
    const bothNumeric =
      as[i] !== '' && bs[i] !== '' && Number.isInteger(ai) && Number.isInteger(bi);
    if (bothNumeric) return bi - ai;
    return as[i]! < bs[i]! ? 1 : -1;
  }
  return bs.length - as.length;
}

// Split only at bracket depth 0: identity ids inside `[...]` may contain `.`.
function splitTopLevelDots(dotted: string): string[] {
  const out: string[] = [];
  let cur = '';
  let depth = 0;
  for (const ch of dotted) {
    if (ch === '[') depth++;
    else if (ch === ']') depth = Math.max(0, depth - 1);
    if (ch === '.' && depth === 0) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}
export function toPointer(dotted: string): string {
  return (
    '/' +
    splitTopLevelDots(dotted)
      .map((s) => s.replace(/~/g, '~0').replace(/\//g, '~1'))
      .join('/')
  );
}

const DRIFT_TIERS = new Set(['declared', 'undeclared']);

const SG_REVERT_SIDE: Record<string, 'ingress' | 'egress'> = {
  SecurityGroupIngress: 'ingress',
  SecurityGroupEgress: 'egress',
};

export interface RevertOptions {
  removeUnrecorded?: boolean;
  schemas?: Map<string, SchemaInfo>;
  maskReadGapKeys?: ReadonlySet<string>;
  stackName?: string;
  // Sibling-declared SG rules, by SG id: merge into the whole-array revert or it deletes them.
  siblingSgRules?: Record<string, { ingress: unknown[]; egress: unknown[] }>;
  liveByLogical?: Map<string, Record<string, unknown>>;
  // Deploy identity for resolving CONTEXT_ARN_DEFAULTS placeholders; when absent, the revert falls
  // back to a bare `remove`.
  identity?: { accountId?: string; region?: string };
  // Must return the pre-strip declared model: derived defaults need its write-only inputs.
  declaredForLogical?: (logicalId: string) => Record<string, unknown> | undefined;
  // Full findings before selection: atomic groups are judged on these.
  fullFindings?: readonly Finding[];
}

function pathSegments(path: string): string[] {
  return path
    .replace(/\[[^\]]*\]/g, '.*')
    .split('.')
    .filter((s) => s.length > 0);
}
function isUnderCreateOnly(findingPath: string, createOnlyPaths: readonly string[]): boolean {
  const f = pathSegments(findingPath);
  for (const co of createOnlyPaths) {
    const c = co.split('.');
    // Match either prefix direction: rewriting a parent of a create-only property is also
    // rejected.
    const common = Math.min(c.length, f.length);
    let match = true;
    for (let i = 0; i < common; i++) {
      if (c[i] !== '*' && f[i] !== '*' && c[i] !== f[i]) {
        match = false;
        break;
      }
    }
    if (match) return true;
  }
  return false;
}

// Added types with no CC delete handler; a type with an SDK_DELETERS entry is exempt.
const CC_DELETE_UNSUPPORTED_ADDED_TYPES = new Set<string>([
  'AWS::EC2::NetworkAclEntry',
  'AWS::Route53::RecordSet',
]);

export function buildRevertPlan(
  findings: Finding[],
  baseline: BaselineFile | undefined,
  opts: RevertOptions = {}
): RevertPlan {
  const itemsByLogical = new Map<string, RevertItem>();
  const notRevertable: NotRevertable[] = [];
  const recorded = baseline?.recorded ?? [];
  const maskGapKeys = maskReadGapKeysOf(findings);
  for (const k of opts.maskReadGapKeys ?? []) maskGapKeys.add(k);
  // Sorted array indices do not map to live indices, so revert the whole array, once.
  const wholeArrayEmitted = new Set<string>();
  const full = opts.fullFindings ?? findings;
  const findingKey = (f: Finding): string => `${f.logicalId}\0${f.path}`;
  const selectedKeys = new Set(findings.map(findingKey));
  const groupBound = new Set<string>();
  const groupMembers = new Map<string, string[]>();
  for (const t of full) {
    const spec = SDK_GROUP_WRITERS[t.resourceType];
    if (!spec || t.path !== spec.trigger || groupBound.has(t.logicalId)) continue;
    if (t.tier !== 'declared' && t.tier !== 'undeclared' && t.tier !== 'ignored') continue;
    groupBound.add(t.logicalId);
    const members = full.filter(
      (m) =>
        m.logicalId === t.logicalId &&
        spec.paths.has(m.path) &&
        (m.tier === 'declared' || m.tier === 'undeclared' || m.tier === 'ignored')
    );
    groupMembers.set(
      t.logicalId,
      members.map((m) => m.path)
    );
    const selected = members.filter((m) => selectedKeys.has(findingKey(m)));
    if (selected.length === 0) {
      groupMembers.delete(t.logicalId);
      continue;
    }
    const why: string[] = [];
    for (const m of members) {
      if (m.tier === 'ignored') why.push(`${m.path} is ignored`);
      else if (m.tier === 'undeclared' && m.unrecorded && !opts.removeUnrecorded)
        why.push(`${m.path} is unrecorded (record it, or pass --remove-unrecorded)`);
      else if (!selectedKeys.has(findingKey(m))) why.push(`${m.path} is not selected`);
    }
    if (why.length > 0)
      notRevertable.push({
        displayId: t.constructPath
          ? withinStackPath(t.constructPath, opts.stackName ?? '')
          : t.logicalId,
        resourceType: t.resourceType,
        path: members.map((m) => m.path).join(', '),
        reason: `these properties revert only together, in one call, and ${why.join('; ')} — nothing is written for any of them`,
      });
    if (why.length > 0) groupMembers.delete(t.logicalId);
  }

  for (let f of findings) {
    const displayId = f.constructPath
      ? withinStackPath(f.constructPath, opts.stackName ?? '')
      : f.logicalId;
    if (
      SDK_GROUP_WRITERS[f.resourceType]?.paths.has(f.path) &&
      groupBound.has(f.logicalId) &&
      !groupMembers.has(f.logicalId)
    )
      continue;
    if (f.tier === 'declared' && f.wholeArrayRevert && f.path !== f.wholeArrayRevert.path) {
      const waKey = `${f.logicalId}\0${f.wholeArrayRevert.path}`;
      if (wholeArrayEmitted.has(waKey)) continue;
      wholeArrayEmitted.add(waKey);
      f = { ...f, path: f.wholeArrayRevert.path, desired: f.wholeArrayRevert.value };
    }
    if (f.autoscalerGoverned) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'managed by Application Auto Scaling — revert would fight the scaler; change the ScalableTarget band / scaling policy, or record/ignore to accept',
      });
      continue;
    }
    if (f.ecsBlueGreenGoverned) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          "managed by an ECS blue/green deployment — revert would fight the deployment controller; update the service's AdvancedConfiguration, or record/ignore to accept",
      });
      continue;
    }
    if (f.tier === 'deleted') {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'deleted — recreate via cdk deploy',
      });
      continue;
    }
    if (f.tier === 'added') {
      if (f.unrecorded && !opts.removeUnrecorded) {
        notRevertable.push({
          displayId,
          resourceType: f.resourceType,
          path: f.path,
          reason:
            'unrecorded — record it if the live resource is right, or --remove-unrecorded to delete it',
        });
        continue;
      }
      // Deleting a recorded-but-changed added resource also requires --remove-unrecorded.
      if (f.desired !== undefined && !opts.removeUnrecorded) {
        notRevertable.push({
          displayId,
          resourceType: f.resourceType,
          path: f.path,
          reason:
            'recorded added resource changed since record — reverting DELETES the whole resource; re-record if the change is right, or --remove-unrecorded to delete it',
        });
        continue;
      }
      if (!f.physicalId) {
        notRevertable.push({
          displayId,
          resourceType: f.resourceType,
          path: f.path,
          reason: 'no physical id',
        });
        continue;
      }
      if (CC_DELETE_UNSUPPORTED_ADDED_TYPES.has(f.resourceType) && !SDK_DELETERS[f.resourceType]) {
        notRevertable.push({
          displayId,
          resourceType: f.resourceType,
          path: f.path,
          reason:
            'out-of-band resource of a type Cloud Control cannot delete (no DeleteResource handler) — remove it manually',
        });
        continue;
      }
      itemsByLogical.set(f.logicalId, {
        logicalId: f.logicalId,
        displayId,
        resourceType: f.resourceType,
        physicalId: f.physicalId,
        kind: 'delete',
        ops: [
          {
            op: 'remove',
            path: '',
            human: `DELETE out-of-band ${f.resourceType} (not in your template)`,
          },
        ],
      });
      continue;
    }
    const bagElement = elbAttributeBagElementOf(f);
    const bagElementRevertible =
      bagElement !== undefined &&
      !SDK_WRITERS[f.resourceType] &&
      SDK_PROP_WRITERS[f.resourceType]?.[bagElement.prop] !== undefined &&
      (f.desired !== undefined ||
        recorded.some((a) => a.logicalId === f.logicalId && a.path === f.path) ||
        elbAttributeDefaultsFor(f.resourceType, opts.declaredForLogical?.(f.logicalId) ?? {}, {})[
          bagElement.key
        ] !== undefined);
    if (
      isUnrevertableNested(f) &&
      !isManagedPolicyAttachmentMember(f) &&
      !isNestedSdkWritable(f) &&
      !bagElementRevertible
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'nested undeclared array-element value — detect/record only, not revertable',
      });
      continue;
    }
    if (!DRIFT_TIERS.has(f.tier)) continue;
    const maskedSiblingUnderPath = (): boolean => {
      if (maskGapKeys.size === 0) return false;
      for (const key of maskGapKeys) {
        const sep = key.indexOf('\0');
        if (key.slice(0, sep) !== f.logicalId) continue;
        const p = key.slice(sep + 1);
        if (p === f.path || p.startsWith(`${f.path}.`)) return true;
      }
      return false;
    };
    if (
      f.tier === 'declared' &&
      (hasGetTemplateMaskedLeaf(f.desired, f.actual) ||
        (f.wholeArrayRevert !== undefined && maskedSiblingUnderPath()))
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'declared value is non-ASCII-masked by GetTemplate ("?") — writing it back would corrupt the live text; redeploy from your CDK app instead',
      });
      continue;
    }
    if (SYNTHETIC_READ_SIGNAL_PATHS[f.resourceType]?.includes(f.path)) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'read-only integrity signal — detect/record only, not revertable',
      });
      continue;
    }
    if (!f.physicalId) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'no physical id',
      });
      continue;
    }
    if (
      SDK_OVERRIDES[f.resourceType] &&
      !SDK_WRITERS[f.resourceType] &&
      !CC_REVERTABLE_DESPITE_READ_OVERRIDE.has(f.resourceType)
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'type not revertable yet',
      });
      continue;
    }
    // Evaluate before the create-only guard: with no revert target, that is the real blocker.
    if (f.tier === 'undeclared' && f.unrecorded && !opts.removeUnrecorded) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'unrecorded — record it if the live value is right, or --remove-unrecorded to remove it',
      });
      continue;
    }
    // SDK rebuild writers (remove and re-create) can apply create-only changes.
    const schema = opts.schemas?.get(f.resourceType);
    if (
      schema &&
      isUnderCreateOnly(f.path, schema.createOnlyPaths) &&
      !SDK_REBUILD_WRITER_TYPES.has(f.resourceType)
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'create-only property — change requires resource replacement',
      });
      continue;
    }
    // AWS forbids an advanced-to-standard SSM Tier downgrade.
    if (
      f.resourceType === 'AWS::SSM::Parameter' &&
      f.path === 'Tier' &&
      f.actual === 'Advanced' &&
      f.desired !== 'Advanced'
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'SSM advanced-tier parameter cannot be downgraded to standard via update — delete and recreate it',
      });
      continue;
    }
    // Unresolved sibling policy names: the per-entry writer would delete sibling-managed inline
    // policies.
    if (f.siblingPolicyNames === 'unresolved') {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'inline policies are managed by a sibling AWS::IAM::Policy whose name could not be resolved — reverting could delete a managed policy',
      });
      continue;
    }
    const propScoped =
      !SDK_WRITERS[f.resourceType] &&
      SDK_PROP_WRITERS[f.resourceType]?.[bagElement?.prop ?? f.path] !== undefined;
    const groupSpec = SDK_GROUP_WRITERS[f.resourceType];
    const inGroup = !SDK_WRITERS[f.resourceType] && !propScoped && !!groupSpec?.paths.has(f.path);
    const groupScoped = inGroup && groupMembers.has(f.logicalId);
    const nestedScoped =
      !SDK_WRITERS[f.resourceType] && !propScoped && !groupScoped && isNestedSdkWritable(f);
    // CC re-serializes JSON-string props with spaces, which providers reject: only an SDK writer
    // works.
    if (
      JSON_STRING_PROPS[f.resourceType]?.has(f.path) &&
      !propScoped &&
      !SDK_WRITERS[f.resourceType]
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'JSON-string property — revert needs a type-specific SDK writer (not available yet)',
      });
      continue;
    }
    if (
      WRITEONLY_NESTED_NO_CC_REVERT[f.resourceType]?.some(
        (p) => f.path === p || f.path.startsWith(`${p}.`)
      ) &&
      !SDK_WRITERS[f.resourceType] &&
      !propScoped &&
      !nestedScoped
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'writeOnly nested property — Cloud Control cannot patch a sub-path; revert needs a type-specific SDK writer (not available yet)',
      });
      continue;
    }
    // `updatable` undefined with no handlers block means no update handler only for SDK_OVERRIDES
    // types.
    const noUpdateHandler = schema?.updatable === false;
    const legacyNoHandlers = schema?.hasHandlers === false && !!SDK_OVERRIDES[f.resourceType];
    if (
      (noUpdateHandler || legacyNoHandlers) &&
      !SDK_WRITERS[f.resourceType] &&
      !propScoped &&
      !nestedScoped
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: legacyNoHandlers
          ? 'CFn-legacy type has no update handler block — detect/record only'
          : 'type has no update handler — detect/record only',
      });
      continue;
    }
    if (
      CC_UPDATE_REJECTED_TYPES.has(f.resourceType) &&
      !SDK_WRITERS[f.resourceType] &&
      !propScoped &&
      !nestedScoped
    ) {
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason:
          'type rejects any Cloud Control patch (Tags minItems:1) — no SDK writer for this path, detect/record only',
      });
      continue;
    }
    const kind: RevertItem['kind'] =
      SDK_WRITERS[f.resourceType] || propScoped || nestedScoped || groupScoped ? 'sdk' : 'cc';

    let toRevert = f;
    const sgSide =
      f.tier === 'declared' && f.resourceType === 'AWS::EC2::SecurityGroup'
        ? SG_REVERT_SIDE[f.path]
        : undefined;
    if (sgSide && Array.isArray(f.desired) && f.physicalId) {
      const sib = opts.siblingSgRules?.[f.physicalId]?.[sgSide] ?? [];
      if (sib.length > 0) toRevert = { ...f, desired: [...(f.desired as unknown[]), ...sib] };
    }
    const declaredModel = opts.declaredForLogical?.(f.logicalId);
    const op = revertOp(toRevert, recorded, opts.identity, declaredModel);
    const key = `${f.logicalId} ${kind}${propScoped ? ` ${bagElement?.prop ?? f.path}` : ''}${
      groupScoped ? ' group' : ''
    }`;
    const item =
      itemsByLogical.get(key) ??
      ({
        logicalId: f.logicalId,
        displayId,
        resourceType: f.resourceType,
        physicalId: f.physicalId,
        kind,
        ops: [],
      } as RevertItem);
    item.ops.push(op);
    // Remove only siblings present live (else the patch fails) and not declared.
    if (kind === 'cc' && op.op === 'add') {
      const live = opts.liveByLogical?.get(f.logicalId);
      for (const sibling of REVERT_COMPANION_REMOVES[`${f.resourceType}\0${f.path}`]?.(op.value) ??
        []) {
        if (declaredModel?.[sibling] !== undefined) continue;
        if (!live || live[sibling] === undefined) continue;
        const siblingPointer = `/${sibling}`;
        if (item.ops.some((o) => o.path === siblingPointer)) continue;
        item.ops.push({
          op: 'remove',
          path: siblingPointer,
          contract: true,
          human: `${sibling} -> remove (incompatible with the restored default)`,
        });
      }
    }
    itemsByLogical.set(key, item);
  }

  for (const [key, item] of [...itemsByLogical]) {
    if (!key.endsWith(' group')) continue;
    const spec = SDK_GROUP_WRITERS[item.resourceType];
    if (!spec) continue;
    const members = groupMembers.get(item.logicalId) ?? [];
    const opPaths = new Set(item.ops.map((o) => o.path.replace(/^\//, '')));
    const missing = members.filter((m) => !opPaths.has(m));
    if (missing.length > 0) {
      itemsByLogical.delete(key);
      const own = notRevertable.filter(
        (n) => n.displayId === item.displayId && members.includes(n.path)
      );
      for (const n of own) notRevertable.splice(notRevertable.indexOf(n), 1);
      notRevertable.push({
        displayId: item.displayId,
        resourceType: item.resourceType,
        path: members.join(', '),
        reason:
          `these properties revert only together, in one call, and ${missing.join(', ')} cannot be reverted` +
          (own.length > 0 ? ` (${own.map((n) => `${n.path}: ${n.reason}`).join('; ')})` : '') +
          ' — nothing is written for any of them',
      });
      continue;
    }
    const res = spec.finalize(item.ops, {
      declared: opts.declaredForLogical?.(item.logicalId) ?? {},
      liveRaw: opts.liveByLogical?.get(item.logicalId),
      physicalId: item.physicalId,
      region: opts.identity?.region ?? '<region>',
    });
    if ('refuse' in res) {
      itemsByLogical.delete(key);
      notRevertable.push({
        displayId: item.displayId,
        resourceType: item.resourceType,
        path: item.ops.map((o) => o.path.replace(/^\//, '')).join(', '),
        reason: res.refuse,
      });
    } else {
      item.ops = res.ops;
    }
  }

  // Strip echoed null husks, or CC rejects a patch of any property on the resource.
  if (opts.liveByLogical) {
    for (const item of itemsByLogical.values()) {
      if (item.kind !== 'cc') continue;
      const live = opts.liveByLogical.get(item.logicalId);
      if (!live) continue;
      item.liveRaw = live;
      const huskOps = nullHuskRemovalOps(live);
      if (huskOps.length > 0) item.ops.unshift(...huskOps);
      if (item.resourceType === 'AWS::GuardDuty::Detector') {
        applyGuardDutyDetectorPatchShape(item, live);
      }
    }
  }

  // DELETE items go last: other resources' refs must be removed first (apply order = plan order).
  const ordered = [...itemsByLogical.values()];
  const items = [
    ...ordered.filter((i) => i.kind !== 'delete'),
    ...ordered.filter((i) => i.kind === 'delete'),
  ];
  return { items, notRevertable };
}

// Raw CFn/SAM may declare numbers/booleans as strings, which CC rejects; `live` gives the real
// type.
function coerceDeclaredScalar(desired: unknown, live: unknown): unknown {
  if (typeof desired !== 'string') return desired;
  if (typeof live === 'number') {
    // Number('') is 0.
    const n = Number(desired);
    if (Number.isFinite(n) && desired.trim() !== '') return n;
    return desired;
  }
  if (typeof live === 'boolean') {
    if (desired === 'true') return true;
    if (desired === 'false') return false;
    return desired;
  }
  return desired;
}

function contextArnDefaultFor(
  resourceType: string,
  path: string,
  identity: RevertOptions['identity']
): unknown {
  const template = CONTEXT_ARN_DEFAULTS[resourceType]?.[path];
  if (template === undefined) return undefined;
  const { accountId, region } = identity ?? {};
  if (accountId === undefined || accountId === '' || region === undefined || region === '') {
    return undefined;
  }
  const partition = partitionForRegion(region).partition;
  const substitute = (t: string): string =>
    t
      .replace('{partition}', partition)
      .replace('{region}', region)
      .replace('{accountId}', accountId);
  return Array.isArray(template) ? template.map(substitute) : substitute(template);
}

// Derived defaults must match classify, and must win over static table values.
function derivedRevertDefaultFor(
  resourceType: string,
  path: string,
  declared: Record<string, unknown> | undefined
): unknown {
  if (!declared) return undefined;
  if (resourceType === 'AWS::Route53::HealthCheck' && path === 'HealthCheckConfig.Port') {
    return route53HealthCheckDerivedPort(
      (declared['HealthCheckConfig'] as Record<string, unknown> | undefined)?.['Type']
    );
  }
  if (resourceType === 'AWS::ElasticLoadBalancingV2::TargetGroup') {
    if (path === 'HealthCheckProtocol') {
      return elbTargetGroupDerivedHealthCheckProtocol(declared['Protocol'], declared['TargetType']);
    }
    if (path === 'HealthCheckPort')
      return elbTargetGroupDerivedHealthCheckPort(declared['Protocol']);
  }
  if (
    resourceType === 'AWS::RDS::DBCluster' &&
    isRdsExpressCluster(declared['WithExpressConfiguration']) &&
    (RDS_CLUSTER_NETWORKING_PATHS as readonly string[]).includes(path)
  ) {
    return rdsClusterDerivedNetworkingDefaults(true)[
      path as (typeof RDS_CLUSTER_NETWORKING_PATHS)[number]
    ];
  }
  if (resourceType === 'AWS::RDS::DBInstance' && path === 'BackupRetentionPeriod') {
    return rdsReplicaDerivedBackupRetention(declared['SourceDBInstanceIdentifier']);
  }
  // DAEMON services derive 100/0, not the static REPLICA 200/100.
  if (resourceType === 'AWS::ECS::Service') {
    if (path === 'DeploymentConfiguration') {
      return ecsDaemonDerivedDeploymentConfiguration(declared['SchedulingStrategy']);
    }
    if (path === 'DeploymentConfiguration.MaximumPercent') {
      return ecsDaemonDerivedMaximumPercent(declared['SchedulingStrategy']);
    }
    if (path === 'DeploymentConfiguration.MinimumHealthyPercent') {
      return ecsDaemonDerivedMinimumHealthyPercent(declared['SchedulingStrategy']);
    }
  }
  if (resourceType === 'AWS::Logs::LogGroup' && path === 'RetentionInDays') {
    return logsDeliveryDerivedRetention(declared['LogGroupClass']);
  }
  return undefined;
}

export const REVERT_COMPANION_REMOVES: Record<string, (value: unknown) => readonly string[]> = {
  'AWS::ElasticLoadBalancingV2::TargetGroup\0HealthCheckProtocol': (value) =>
    value === 'TCP' ? ['Matcher', 'HealthCheckPath'] : [],
  'AWS::EC2::Volume\0VolumeType': (value) =>
    value === 'gp2' || value === 'standard' || value === 'st1' || value === 'sc1'
      ? ['Iops', 'Throughput']
      : value === 'io1' || value === 'io2'
        ? ['Throughput']
        : [],
  'AWS::ECS::Service\0DeploymentConfiguration': () => ['DesiredCount'],
};

function revertOp(
  f: Finding,
  recorded: BaselineFile['recorded'],
  identity?: RevertOptions['identity'],
  declaredModel?: Record<string, unknown>
): PatchOp {
  const pointer = toPointer(f.path);
  if (f.tier === 'declared') {
    return {
      op: 'add',
      path: pointer,
      value: coerceDeclaredScalar(f.desired, f.actual),
      // `prior` lets per-entry writers delete entries, e.g. a rogue inline policy.
      prior: f.actual,
      ...(f.attributeKey !== undefined && { attributeKey: f.attributeKey }),
      human: `${f.path}${f.attributeKey ? `[${f.attributeKey}]` : ''} -> deployed-template value`,
    };
  }
  const wasRecorded = recorded.find((a) => a.logicalId === f.logicalId && a.path === f.path);
  const bagEl = elbAttributeBagElementOf(f);
  if (bagEl) {
    const baselineValue = f.desired !== undefined ? f.desired : wasRecorded?.value;
    const value =
      baselineValue !== undefined
        ? baselineValue
        : elbAttributeDefaultsFor(f.resourceType, declaredModel ?? {}, {})[bagEl.key];
    if (value !== undefined) {
      return {
        op: 'add',
        path: toPointer(bagEl.prop),
        value,
        prior: f.actual,
        attributeKey: bagEl.key,
        human: `${bagEl.prop}[${bagEl.key}] -> ${
          baselineValue !== undefined
            ? 'baseline value'
            : 'AWS default (undeclared, not in baseline)'
        }`,
      };
    }
  }
  if (f.actual === undefined && f.desired !== undefined) {
    return {
      op: 'add',
      path: pointer,
      value: f.desired,
      human: `${f.path} -> restore baseline value`,
    };
  }
  if (wasRecorded) {
    return {
      op: 'add',
      path: pointer,
      value: wasRecorded.value,
      prior: f.actual,
      human: `${f.path} -> baseline value`,
    };
  }
  // Must precede the static routes: a derived value overrides them (RDS replica
  // BackupRetentionPeriod is 0).
  const derivedDefault = derivedRevertDefaultFor(f.resourceType, f.path, declaredModel);
  if (derivedDefault !== undefined) {
    return {
      op: 'add',
      path: pointer,
      value: derivedDefault,
      prior: f.actual,
      human: `${f.path} -> AWS default (derived from declared inputs)`,
    };
  }
  const setDefaultKey = `${f.resourceType}\0${f.path}`;
  const knownDefault =
    KNOWN_DEFAULTS[f.resourceType]?.[f.path] ??
    REVERT_SET_DEFAULT_VALUES[setDefaultKey] ??
    contextArnDefaultFor(f.resourceType, f.path, identity);
  if (knownDefault !== undefined && REVERT_SET_DEFAULT_PATHS.has(setDefaultKey)) {
    return {
      op: 'add',
      path: pointer,
      value: knownDefault,
      prior: f.actual,
      human: `${f.path} -> AWS default (undeclared, not in baseline)`,
    };
  }
  const nestedDefault = KNOWN_DEFAULT_PATHS[f.resourceType]?.[f.path.replace(/\[[^\]]*\]/g, '.*')];
  if (nestedDefault !== undefined) {
    return {
      op: 'add',
      path: pointer,
      value: nestedDefault,
      prior: f.actual,
      human: `${f.path} -> AWS default (undeclared, not in baseline)`,
    };
  }
  return {
    op: 'remove',
    path: pointer,
    prior: f.actual,
    human: `${f.path} -> remove (undeclared, not in baseline)`,
  };
}

function valueAtDottedPath(model: Record<string, unknown>, path: string): unknown {
  let node: unknown = model;
  for (const seg of path.split('.')) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[seg];
  }
  return node;
}

// CC update drops write-only props absent from the patch, so re-include declared ones.
export function writeOnlyReincludeOps(
  declared: Record<string, unknown> | undefined,
  schema: SchemaInfo | undefined,
  existingOps: PatchOp[],
  resourceType?: string,
  live?: Record<string, unknown>,
  declaredSourced?: ReadonlySet<string>
): PatchOp[] {
  if (!declared || !schema) return [];
  const overrideReadable = resourceType
    ? (WRITEONLY_REINCLUDE_OVERRIDE_READABLE[resourceType] ?? [])
    : [];
  const writeOnlyPaths = [
    ...schema.writeOnlyPaths,
    ...overrideReadable.filter((p) => !schema.writeOnlyPaths.includes(p)),
  ];
  if (writeOnlyPaths.length === 0) return [];
  const touched = new Set(existingOps.map((o) => o.path));
  const skipPrefixes = resourceType ? (WRITEONLY_REINCLUDE_SKIP[resourceType] ?? []) : [];
  const ops: PatchOp[] = [];
  // Includes nested write-only paths, or credentials like LoginProfile.Password get reset.
  for (const path of writeOnlyPaths) {
    if (path.includes('*')) continue;
    if (skipPrefixes.some((p) => path === p || path.startsWith(`${p}.`))) continue;
    // Any op on a create-only path fails the whole patch.
    if (isUnderCreateOnly(path, schema.createOnlyPaths)) continue;
    // Re-including a write-only conditional-create-only prop also fails the update.
    if (isUnderCreateOnly(path, schema.conditionalCreateOnlyPaths ?? [])) continue;
    const fromLive = overrideReadable.includes(path) && !declaredSourced?.has(path);
    if (overrideReadable.includes(path) && valueAtDottedPath(declared, path) === undefined)
      continue;
    const value = fromLive
      ? live
        ? valueAtDottedPath(live, path)
        : undefined
      : valueAtDottedPath(declared, path);
    if (value === undefined || value === UNRESOLVED || hasUnresolved(value)) continue;
    const pointer = toPointer(path);
    if (touched.has(pointer)) continue;
    ops.push({
      op: 'add',
      path: pointer,
      value,
      human: `${path} -> re-include write-only (Cloud Control read-modify-write contract)`,
    });
  }
  return ops;
}

function asTagList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
// A `/Tags` revert must keep live `aws:*` tags, or AWS rejects the untag.
function preserveManagedTags(op: PatchOp, pointer: string, liveTags: unknown): PatchOp {
  if (liveTags !== null && typeof liveTags === 'object' && !Array.isArray(liveTags)) {
    const managedMap = Object.fromEntries(
      Object.entries(liveTags).filter(([k]) => k.startsWith('aws:'))
    );
    if (Object.keys(managedMap).length === 0) return op;
    const userMap =
      op.op === 'add' &&
      op.value !== null &&
      typeof op.value === 'object' &&
      !Array.isArray(op.value)
        ? Object.fromEntries(
            Object.entries(op.value as Record<string, unknown>).filter(
              ([k]) => !k.startsWith('aws:')
            )
          )
        : {};
    return {
      op: 'add',
      path: pointer,
      value: { ...userMap, ...managedMap },
      ...(op.prior !== undefined && { prior: op.prior }),
      human: `${op.human} (preserving aws:* managed tags)`,
    };
  }
  const managed = awsManagedTags(liveTags);
  if (managed.length === 0) return op;
  const userTags =
    op.op === 'add' ? asTagList(op.value).filter((t) => awsManagedTags([t]).length === 0) : [];
  return {
    op: 'add',
    path: pointer,
    value: [...userTags, ...managed],
    ...(op.prior !== undefined && { prior: op.prior }),
    human: `${op.human} (preserving aws:* managed tags)`,
  };
}
export function tagPreservingOps(
  ops: PatchOp[],
  liveRaw: Record<string, unknown> | undefined
): PatchOp[] {
  let changed = false;
  const out = ops.map((op) => {
    const name = /^\/([^/]+)$/.exec(op.path)?.[1];
    if (name === undefined || !TAG_PROPERTY_NAMES.has(name)) return op;
    const rewritten = preserveManagedTags(op, op.path, liveRaw?.[name]);
    if (rewritten !== op) changed = true;
    return rewritten;
  });
  return changed ? out : ops;
}

// CC rejects any patch on these types; SDK-writer-covered paths stay revertable.
const CC_UPDATE_REJECTED_TYPES = new Set<string>([
  'AWS::KinesisVideo::Stream',
  'AWS::KinesisVideo::SignalingChannel',
]);

export const CC_UPDATE_REJECTED_EMPTY_PATHS: Record<string, readonly string[]> = {
  'AWS::VpcLattice::Rule': ['/Match/HttpMatch/HeaderMatches'],
  // The service echoes empty values that its own update rejects, so strip them; `*` matches every
  // array index.
  'AWS::ImageBuilder::DistributionConfiguration': [
    '/Distributions/*/AmiDistributionConfiguration/TargetAccountIds',
    '/Distributions/*/FastLaunchConfigurations',
    '/Distributions/*/LaunchTemplateConfigurations',
  ],
  'AWS::Lambda::EventInvokeConfig': [
    '/DestinationConfig/OnSuccess',
    '/DestinationConfig/OnFailure',
  ],
  'AWS::Lambda::EventSourceMapping': ['/DestinationConfig/OnFailure'],
};
function expandPointer(model: unknown, pointer: string): { pointer: string; value: unknown }[] {
  let frontier: { path: string[]; node: unknown }[] = [{ path: [], node: model }];
  for (const seg of pointer.split('/').slice(1)) {
    const next: { path: string[]; node: unknown }[] = [];
    for (const { path, node } of frontier) {
      if (seg === '*') {
        if (Array.isArray(node))
          node.forEach((el, i) => next.push({ path: [...path, String(i)], node: el }));
      } else if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
        next.push({ path: [...path, seg], node: (node as Record<string, unknown>)[seg] });
      }
    }
    frontier = next;
  }
  return frontier.map(({ path, node }) => ({ pointer: `/${path.join('/')}`, value: node }));
}
function isEmptyHusk(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (value !== null && typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

export function rejectedEmptyStripOps(
  resourceType: string,
  ops: PatchOp[],
  liveRaw: Record<string, unknown> | undefined
): PatchOp[] {
  const pointers = CC_UPDATE_REJECTED_EMPTY_PATHS[resourceType];
  if (!pointers || !liveRaw || ops.length === 0) return [];
  const out: PatchOp[] = [];
  for (const pointer of pointers) {
    for (const { pointer: concrete, value } of expandPointer(liveRaw, pointer)) {
      if (!isEmptyHusk(value)) continue;
      const covered = ops.some((o) => concrete === o.path || concrete.startsWith(`${o.path}/`));
      if (covered) continue;
      out.push({
        op: 'remove',
        path: concrete,
        human: `${concrete.slice(1).replaceAll('/', '.')} -> drop service-echoed empty husk (service rejects it on update)`,
      });
    }
  }
  return out;
}

export function hasArrayIndexSegment(pointer: string): boolean {
  return pointer.split('/').some((seg) => /^\d+$/.test(seg));
}

export const POINTER_ABSENT = Symbol('pointer-absent');
export function rawValueAtPointer(model: Record<string, unknown>, pointer: string): unknown {
  let node: unknown = model;
  for (const rawSeg of pointer.split('/').slice(1)) {
    const seg = rawSeg.replace(/~1/g, '/').replace(/~0/g, '~');
    if (Array.isArray(node)) {
      if (!/^\d+$/.test(seg)) return POINTER_ABSENT;
      const idx = Number(seg);
      if (idx >= node.length) return POINTER_ABSENT;
      node = node[idx];
    } else if (node !== null && typeof node === 'object') {
      if (!Object.hasOwn(node as Record<string, unknown>, seg)) return POINTER_ABSENT;
      node = (node as Record<string, unknown>)[seg];
    } else {
      return POINTER_ABSENT;
    }
  }
  return node;
}

/**
 * Indexed ops with a `prior` get a `test` so a shifted array fails closed. Test the RAW live value:
 * `prior` is normalized, and Cloud Control can reject it.
 */
export function toPatchDocument(
  item: RevertItem,
  liveRaw: Record<string, unknown> | undefined = item.liveRaw
): string {
  const doc: { op: string; path: string; value?: unknown }[] = [];
  for (const { op, path, value, prior } of item.ops) {
    if (hasArrayIndexSegment(path) && prior !== undefined) {
      const rawValue = liveRaw ? rawValueAtPointer(liveRaw, path) : POINTER_ABSENT;
      const testValue = rawValue === POINTER_ABSENT ? prior : rawValue;
      doc.push({ op: 'test', path, value: testValue });
    }
    doc.push(op === 'remove' ? { op, path } : { op, path, value });
  }
  return JSON.stringify(doc);
}
