// Build a revert plan from drift findings (pure — no AWS). Revert writes the
// DESIRED value back to AWS:
//   declared drift   -> the deployed-template value (finding.desired)
//   undeclared drift -> the baseline value if recorded before (restore), else
//                       REMOVE (the value appeared since a snapshot-complete record)
//   removed-undeclared (baseline value gone) -> re-add the baseline value
// UNRECORDED values (R62: no baseline entry, resource never snapshot-complete)
// are not drift and have no revert target — notRevertable unless
// --remove-unrecorded explicitly turns them into REMOVE ops.
// Not revertable: readGap / unresolved / skipped, and (v1) the SDK-override
// CC-gap types (revert for those is a follow-up).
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

// Per type, the writeOnly props that an SDK_SUPPLEMENTS reader makes COMPARABLE
// (detection works) but Cloud Control still cannot revert via a nested sub-path patch
// (CC can't navigate into a writeOnly prop it can't read) AND no type-specific SDK
// writer covers yet. Findings under these paths are reported not-revertable instead of
// emitting a CC patch that always fails. (ECS `ServiceConnectConfiguration` GRADUATED
// out of this table — it now reverts via the `SDK_NESTED_WRITERS` UpdateService writer.
// ECS `VolumeConfigurations` will populate it once that prop is projected.)
// (AWS::MSK::Configuration `ServerProperties` GRADUATED out of this table — it now reverts
// via the `SDK_PROP_WRITERS` kafka:UpdateConfiguration writer, which creates the next
// revision carrying the desired properties.)
const WRITEONLY_NESTED_NO_CC_REVERT: Record<string, readonly string[]> = {};

// Per type, SYNTHETIC top-level fields an SDK_SUPPLEMENTS reader COMPUTES (not real AWS
// properties) as an integrity signal for a value that is otherwise unreadable —
// AWS::ElasticLoadBalancingV2::TrustStore `CaCertificatesBundleSha256` (a digest of the
// live CA bundle content, #505), AWS::Lambda::Function `CodeSha256` (the writeOnly function
// code's digest from lambda:GetFunction, #646), and AWS::Glue::Job `ScriptSha256` (a
// fetch-and-hash of the ETL script at S3 Command.ScriptLocation, #1346). They surface as
// undeclared drift that `record` snapshots (so a later content/code/script swap re-surfaces),
// but they have no write target, so a revert on one is reported not-revertable rather than
// emitting a `remove` that always fails. For CodeSha256 / ScriptSha256 the original bytes are
// gone, so the only remedy is to redeploy / re-upload the intended code.
const SYNTHETIC_READ_SIGNAL_PATHS: Record<string, readonly string[]> = {
  'AWS::ElasticLoadBalancingV2::TrustStore': ['CaCertificatesBundleSha256'],
  'AWS::Lambda::Function': ['CodeSha256'],
  'AWS::Glue::Job': ['ScriptSha256'],
};

// Write-only path PREFIXES that must NOT be re-included into a CC read-modify-write
// patch that does not otherwise touch them: for these, re-sending the declared value is
// not a harmless keep-alive but a SIDE-EFFECTFUL write. AWS::Lambda::Function `Code` is
// the case: the update handler treats a patched-in Code value as an UpdateFunctionCode
// call, re-packaging the deployment artifact (byte-nondeterministically for an inline
// ZipFile), so a revert of an UNRELATED property (e.g. TracingConfig) silently redeploys
// the function code and CHANGES the live CodeSha256 — invalidating the recorded baseline
// (the #646 synthetic read signal) and leaving a permanent post-revert drift the revert
// itself created. Omitting Code is safe by the create-only-skip argument above: function
// code cannot silently vanish (the provider preserves an absent Code on update); it is
// not a credential the handler would reset. Live-proven 2026-07-14 (revconv-hunt:
// reverting TracingConfig re-included Code.ZipFile and CodeSha256 moved off baseline).
const WRITEONLY_REINCLUDE_SKIP: Record<string, readonly string[]> = {
  'AWS::Lambda::Function': ['Code'],
};

// The MIRROR of WRITEONLY_REINCLUDE_SKIP: registry-schema write-only props that
// `exemptOverrideReadable` (schema/schema-strip.ts OVERRIDE_READABLE_WRITEONLY) REMOVES from
// `schema.writeOnlyPaths` because an SDK reader projects them for COMPARE — yet Cloud
// Control's own read handler still cannot return them, so its UpdateResource
// read-modify-write still drops them and they must STILL be re-included. The exemption
// is a compare-side fact; the CC update contract is unchanged by it. Without this the
// re-include loop never saw these paths in production (unit tests passed a raw schema).
// AWS::ECS::Service `VolumeConfigurations` is the case: reverting DesiredCount on a
// service whose task definition has a `configuredAtLaunch` EBS volume failed live with
// "Task definition has configuredAtLaunch volume but no volume configuration provided at
// runtime" (#1941). Opt-in per prop, not the whole exempt table: re-including e.g.
// LaunchTemplateData or ElasticBeanstalk OptionSettings would be a side-effectful write
// (a new template version / an environment update), the WRITEONLY_REINCLUDE_SKIP class.
//
// These props are re-included from the LIVE model (the SDK supplement's projection), NEVER
// the declared one. Unlike a true write-only prop they are readable, so an out-of-band
// change to them is its own finding (reverted by the SDK writer); a user who reverts an
// unrelated prop but deselects or ignores that finding must keep the live value. The
// re-include is a PRESERVE (read-modify-write) op, so it carries what is live. With no live
// value (the supplement failed, or the service has none) it is SKIPPED, never filled from
// the declared model: a skip can at worst fail the update honestly (the #1941 error),
// whereas a declared fallback could silently revert a drift the user chose to keep.
//
// Never add a create-only prop here: on a DescribeType failure the schema is the EMPTY
// fallback (schema/schema-strip.ts), so the create-only skip below would not see it and the
// op would reach Cloud Control, which rejects any create-only path on update.
const WRITEONLY_REINCLUDE_OVERRIDE_READABLE: Record<string, readonly string[]> = {
  'AWS::ECS::Service': ['VolumeConfigurations'],
};

// The override-readable props (above) of `resourceType` that a SELECTED `sdk` item of the
// same resource is itself reverting (an op at or under the prop). For these the Cloud
// Control re-include must carry the DECLARED value — exactly what that SDK writer sends —
// not the drifted live one: the items apply in no guaranteed order, so a live-valued
// re-include applied AFTER the writer would write the drift straight back (#1941 M2).
// Evaluate it on the POST-selection plan, so a deselected sdk item does not count.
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

// SDK-override types that are nonetheless Cloud Control FULLY_MUTABLE — their override
// exists only to work around a READ quirk, NOT because CC cannot UPDATE them, so a CC
// UpdateResource revert is valid and they are EXEMPT from the "read-override => not
// revertable" rule below. AWS::Scheduler::Schedule is the case: its CC read handler
// only looks in the DEFAULT schedule group (the override reads via Scheduler
// GetSchedule with the declared GroupName), but CC can update it fine. Verified live —
// a schedule State revert via CC succeeds for the common default-group case. (A
// non-default-group schedule would fail at apply with a clear AWS error, not silently.)
// AWS::Cognito::IdentityPool: the override exists only to ENRICH the CC read with the
// writeOnly CognitoEvents (CC reads/updates every base property — AllowClassicFlow,
// providers, … — fine). So base-property reverts route through CC UpdateResource as
// normal; only the CognitoEvents path takes its dedicated SDK_PROP_WRITER.
// AWS::EC2::EIP (#1317): CC reports it FULLY_MUTABLE; the readEc2Eip override exists only because
// CC GetResource ValidationExceptions on EIP's composite `[PublicIp, AllocationId]` identifier, so
// reads go via DescribeAddresses — a mere READ workaround, not an update gap. A CC UpdateResource
// revert (e.g. an out-of-band Tags change) works once addressed by the composite id the
// CC_IDENTIFIER_ADAPTERS EIP entry resolves. Verified live: `<PublicIp>|<AllocationId>` CC
// UpdateResource of Tags converges.
const CC_REVERTABLE_DESPITE_READ_OVERRIDE = new Set<string>([
  'AWS::Scheduler::Schedule',
  'AWS::Cognito::IdentityPool',
  'AWS::EC2::EIP',
]);

// Properties whose undeclared "appeared since record" revert must EXPLICITLY write the
// AWS default value (an `add` of KNOWN_DEFAULTS[type][path]) instead of an RFC6902
// `remove`. The default revert for such a value is `remove`, which for most types makes
// the provider clear the property (IAM Role Description -> "", Tags -> untagged) or
// delete a sub-config that AWS then re-defaults (S3 DeleteBucketOwnershipControls,
// VersioningConfiguration -> Suspended). But a handful of providers leave the property
// UNCHANGED when it is simply absent from the desired model — so `remove` is a SILENT
// no-op (Cloud Control reports SUCCESS yet the live value persists). IAM's UpdateRole is
// the proven case: it ignores a missing MaxSessionDuration, so reverting an out-of-band
// 7200 back toward the 3600 default never converged. For these, write the known default
// explicitly. Keyed `${resourceType}\0${propertyPath}`; the value comes from the same
// KNOWN_DEFAULTS table (single source of truth), so an entry here without a matching
// KNOWN_DEFAULTS default falls through to `remove`. Curated rather than "every
// KNOWN_DEFAULTS entry" on purpose: KNOWN_DEFAULTS holds read-side COMPARE shapes (some
// projected/normalized, not valid CC write inputs), and most entries already converge
// via `remove` — broadening blindly would regress them and risk writing an unwritable
// shape. Add a property here only once a `remove` no-op is observed for it.
//   - AWS::Lambda::Alias Description: UpdateAlias ignores an OMITTED description (keeps
//     the existing value), so a bare `remove` is a silent no-op — Cloud Control reports
//     SUCCESS yet the live description persists. Writing the empty-string default (an
//     `add /Description ""`) clears it. Both behaviours proven live.
// Exported so a guard test can assert every KNOWN_DEFAULTS UserPool fold has a matching
// entry here (#702): UpdateUserPool ignores an omitted property, so a fold WITHOUT an RSDP
// entry silently reverts as a no-op `remove`. Keyed `${resourceType}\0${path}`.
export const REVERT_SET_DEFAULT_PATHS = new Set<string>([
  // #1753: ElastiCache ModifyServerlessCache leaves an OMITTED Description unchanged — a
  // bare `remove` of an out-of-band description reports SUCCESS yet the value persists
  // (silent no-op, proven via explicit CC patches on a CC-created cache, 2026-08-11);
  // the explicit `add` of the one-space KNOWN_DEFAULTS placeholder converges.
  'AWS::ElastiCache::ServerlessCache\0Description',
  // EC2 ModifyCapacityReservation leaves an OMITTED property unchanged — a bare `remove`
  // of an out-of-band InstanceMatchCriteria=targeted or EndDateType=limited reports
  // SUCCESS yet the live value persists (silent no-op, proven via explicit Cloud Control
  // patches on a CLI-created reservation, hunt 2026-07-21). Writing the KNOWN_DEFAULTS
  // defaults explicitly converges: `add /InstanceMatchCriteria open` restores open
  // matching, and `add /EndDateType unlimited` combined with the sibling EndDate `remove`
  // (the same resource patch) clears an out-of-band end date — unlimited ALONE is
  // rejected while the model still carries EndDate, so the pair matters. (EndDate itself
  // stays a plain `remove`: its KNOWN_DEFAULTS pin is the literal read-echo string
  // "null", not a writable value.)
  'AWS::EC2::CapacityReservation\0InstanceMatchCriteria',
  'AWS::EC2::CapacityReservation\0EndDateType',
  // #1725: CodeDeploy UpdateDeploymentGroup keeps an OMITTED DeploymentConfigName — a bare
  // `remove` of an out-of-band config-name change reports SUCCESS yet the live value
  // persists (silent no-op, live-hit on the 2026-08-03 enum-added2 hunt). The explicit
  // `add /DeploymentConfigName CodeDeployDefault.OneAtATime` (the #1723 KNOWN_DEFAULTS pin)
  // converges — stackless CC probe 2026-08-03. #1736: the sibling DeploymentStyle
  // whole-object pin shares the keep-omitted contract — its off-default shape IS reachable
  // once a standalone target group exists (no load balancer needed: UpdateDeploymentGroup
  // accepts WITH_TRAFFIC_CONTROL + targetGroupInfoList naming a bare TG), and the bare
  // `remove` was a live-proven silent no-op (cdstyle-hunt 2026-08-09). The explicit
  // `add /DeploymentStyle {IN_PLACE, WITHOUT_TRAFFIC_CONTROL}` (the #1723 KNOWN_DEFAULTS
  // pin) was CC-patch-proven to converge even while LoadBalancerInfo is still attached.
  // The LoadBalancerInfo that same OOB flip attaches no-ops on `remove` identically and
  // has no KNOWN_DEFAULTS source — its clearing write (an explicit empty
  // TargetGroupInfoList) lives in REVERT_SET_DEFAULT_VALUES.
  'AWS::CodeDeploy::DeploymentGroup\0DeploymentConfigName',
  'AWS::CodeDeploy::DeploymentGroup\0DeploymentStyle',
  'AWS::CodeDeploy::DeploymentGroup\0LoadBalancerInfo',
  // #1666: writeDlmLifecyclePolicy builds the Update payload from the desired model, so a
  // bare `remove` of the default-policy shorthand RetainInterval never reaches the call —
  // UpdateLifecyclePolicy keeps the live value (silent no-op, live-proven: an out-of-band
  // 7->5 survived a "reverted" report). Write the documented default 7 (the #1663
  // KNOWN_DEFAULTS pin) explicitly so the revert converges.
  'AWS::DLM::LifecyclePolicy\0RetainInterval',
  // #1668: CreateInterval shares the same writer/silent-no-op contract (a bare `remove`
  // never reaches UpdateLifecyclePolicy) — write the documented default 1 explicitly.
  'AWS::DLM::LifecyclePolicy\0CreateInterval',
  'AWS::IAM::Role\0MaxSessionDuration',
  // IAM UpdateRole ignores an omitted Description the same way it ignores an omitted
  // MaxSessionDuration (both are UpdateRole params) — a `remove` revert of an out-of-band
  // description is a silent no-op, so write the empty-string default (from KNOWN_DEFAULTS)
  // back explicitly. Precedent: AWS::Lambda::Alias Description below (UpdateAlias ignores an
  // omitted description → an explicit "" write is needed). (Role Path is create-only → not
  // reachable as undeclared drift, correctly barred and NOT listed here.)
  'AWS::IAM::Role\0Description',
  'AWS::Lambda::Alias\0Description',
  // Cognito UpdateIdentityPool ignores an omitted AllowClassicFlow (live-observed: a
  // `remove` revert of an out-of-band `true` is a silent no-op), so write the `false`
  // default explicitly.
  'AWS::Cognito::IdentityPool\0AllowClassicFlow',
  // Transfer UpdateServer ignores an omitted SecurityPolicyName (live-observed: a
  // `remove` revert of an out-of-band non-default policy reports SUCCESS yet the live
  // value persists), so write the default policy (TransferSecurityPolicy-2018-11) back
  // explicitly. The value comes from KNOWN_DEFAULTS.
  'AWS::Transfer::Server\0SecurityPolicyName',
  // Same UpdateServer omit-ignored behavior for the other mutable server-config props that
  // KNOWN_DEFAULTS folds — all set via the same UpdateServer call proven to keep an omitted
  // property. Write their KNOWN_DEFAULTS defaults back explicitly so an out-of-band change
  // reverts as a set-to-default rather than a silent `remove` no-op. IpAddressType ("IPV4")
  // is a scalar; ProtocolDetails ({PassiveIp:'AUTO', SetStatOption:'DEFAULT',
  // TlsSessionResumptionMode:'ENFORCED'}) and S3StorageOptions
  // ({DirectoryListingOptimization:'DISABLED'}) are whole-object defaults. (Domain is
  // create-only → barred and NOT listed here.)
  'AWS::Transfer::Server\0IpAddressType',
  'AWS::Transfer::Server\0ProtocolDetails',
  'AWS::Transfer::Server\0S3StorageOptions',
  // App Runner UpdateService IGNORES an omitted top-level config object (live-observed:
  // a `remove` revert of an out-of-band HealthCheckConfiguration reports SUCCESS yet the
  // live value persists — mutated Interval 5->10 survived the revert). Write the whole
  // KNOWN_DEFAULTS default object back explicitly so revert converges. NetworkConfiguration
  // is the same provider behavior (top-level object AWS materializes; UpdateService keeps
  // the existing value on omit) and writing its default public-IPV4 config back is safe /
  // idempotent whether or not the omit no-ops.
  'AWS::AppRunner::Service\0HealthCheckConfiguration',
  'AWS::AppRunner::Service\0NetworkConfiguration',
  // Amazon Location UpdateTracker IGNORES an omitted PositionFiltering (live-observed on
  // location-rich 2026-07-07: a `remove` revert of an out-of-band AccuracyBased reported
  // SUCCESS yet the live value stayed AccuracyBased — "1 drift remain"). Write the
  // "TimeBased" default (from KNOWN_DEFAULTS) back explicitly so revert converges.
  'AWS::Location::Tracker\0PositionFiltering',
  // UpdateTracker likewise ignores an omitted PricingPlan (same omit-ignored provider
  // behavior) — write the "RequestBasedUsage" default (from KNOWN_DEFAULTS) back explicitly.
  // (Deprecated field, near-zero drift; listed for completeness so a `remove` no-op cannot
  // leave a non-converging revert.)
  'AWS::Location::Tracker\0PricingPlan',
  // Amazon Location UpdatePlaceIndex likewise IGNORES an omitted DataSourceConfiguration
  // (live-observed 2026-07-07: a `remove` revert of an out-of-band IntendedUse=Storage
  // reported SUCCESS yet the live value stayed Storage — "1 drift remain"). Write the whole
  // {IntendedUse:"SingleUse"} default object back explicitly (2nd object-valued entry after
  // AppRunner) so revert converges.
  'AWS::Location::PlaceIndex\0DataSourceConfiguration',
  // UpdatePlaceIndex likewise ignores an omitted PricingPlan — write the "RequestBasedUsage"
  // default (from KNOWN_DEFAULTS) back explicitly (deprecated field, twin of the Tracker
  // PricingPlan entry above; listed for completeness).
  'AWS::Location::PlaceIndex\0PricingPlan',
  // EventBridge UpdateApiDestination IGNORES an omitted InvocationRateLimitPerSecond
  // (live-observed on events-apidest-rich 2026-07-08: a `remove` revert of an out-of-band
  // 50 reported SUCCESS yet the live value stayed 50 — "1 drift remain"). Write the 300
  // default (from KNOWN_DEFAULTS) back explicitly so revert converges.
  'AWS::Events::ApiDestination\0InvocationRateLimitPerSecond',
  // Cognito UpdateUserPool is a FULL-PUT provider: it IGNORES an omitted property and keeps
  // the existing live value, so a bare `remove` revert of an out-of-band change is a silent
  // no-op. Live-proven for DeletionProtection (#630, reproduced twice: a bare pool set to
  // ACTIVE out of band, then `revert --remove-unrecorded` planned a `remove`, reported
  // CLEAN, yet the live pool stayed ACTIVE). MfaConfiguration and UserPoolTier are the same
  // provider family (same UpdateUserPool omit-ignored behavior), so write their KNOWN_DEFAULTS
  // defaults (INACTIVE / OFF / ESSENTIALS) back explicitly — idempotent and safe.
  'AWS::Cognito::UserPool\0DeletionProtection',
  'AWS::Cognito::UserPool\0MfaConfiguration',
  'AWS::Cognito::UserPool\0UserPoolTier',
  // Policies is the same UpdateUserPool omit-ignored behavior (#702, live-proven: mutating
  // PasswordPolicy.MinimumLength out of band, then `revert --remove-unrecorded` planned a
  // `remove`, reported reverted, yet the live pool stayed MinimumLength=10). Its whole-object
  // KNOWN_DEFAULTS default (min length 8, all four char classes, 7-day temp lifetime, PASSWORD
  // first factor) is written back explicitly so revert converges.
  // BLAST RADIUS: UpdateUserPool ignores EVERY omitted field, so ANY future UserPool
  // KNOWN_DEFAULTS addition needs a matching entry here (a guard test asserts this pairing so
  // a future fold cannot silently regress to a `remove` no-op — see revert-cognito-rsdp-702).
  'AWS::Cognito::UserPool\0Policies',
  // The remaining six UserPool KNOWN_DEFAULTS folds (#702, addendum 2026-07-10): each has a
  // fold but was still planning a bare `remove` that UpdateUserPool ignores. Two are
  // security-relevant out of band — EmailConfiguration switched to a DEVELOPER SES identity
  // (mail interception) and AccountRecoverySetting weakened (account-takeover surface) would
  // be detected yet never revertable without an explicit set-default write. The set-default
  // value for each resolves from KNOWN_DEFAULTS (VerificationMessageTemplate
  // {DefaultEmailOption:'CONFIRM_WITH_CODE'} / AccountRecoverySetting {RecoveryMechanisms:[...]}
  // / EmailConfiguration {EmailSendingAccount:'COGNITO_DEFAULT'} / KeyConfiguration
  // {KeyType:'AWS_OWNED_KEY'} / IssuerConfiguration {Type:'ORIGINAL'} /
  // WebAuthnFactorConfiguration 'SINGLE_FACTOR').
  'AWS::Cognito::UserPool\0VerificationMessageTemplate',
  'AWS::Cognito::UserPool\0AccountRecoverySetting',
  'AWS::Cognito::UserPool\0EmailConfiguration',
  'AWS::Cognito::UserPool\0KeyConfiguration',
  'AWS::Cognito::UserPool\0IssuerConfiguration',
  'AWS::Cognito::UserPool\0WebAuthnFactorConfiguration',
  // SNS SetSubscriptionAttributes HARD-FAILS a `remove` of FilterPolicyScope (#630,
  // live-proven: setting it to MessageBody out of band, then reverting via `remove` fails with
  // InvalidRequest "FilterPolicyScope: Invalid value [null]. Please use either MessageBody or
  // MessageAttributes"). SNS refuses to clear the attribute, so revert can only converge by
  // SETTING the "MessageAttributes" default (from KNOWN_DEFAULTS) explicitly.
  'AWS::SNS::Subscription\0FilterPolicyScope',
  // InternetMonitor UpdateMonitor IGNORES an omitted Status (live-proven follow-up to the
  // #626 fold: a monitor paused out of band to INACTIVE, then `revert --remove-unrecorded`
  // planned a `remove`, reported CLEAN, yet live `get-monitor` stayed INACTIVE). Write the
  // "ACTIVE" default (from KNOWN_DEFAULTS) back explicitly so revert converges.
  'AWS::InternetMonitor::Monitor\0Status',
  // ECR Repository UpdateResource IGNORES an omitted ImageTagMutability (live-proven on
  // echo-barest 2026-07-14, #1580: a barest repo flipped to IMMUTABLE out of band, then
  // `revert` planned a `remove`, Cloud Control reported `reverted: Repo`, yet
  // `describe-repositories` stayed IMMUTABLE — the convergence re-read reported "1 drift
  // remain"). The ECR CC handler does a partial update, so an omitted ImageTagMutability
  // keeps the current value instead of reconciling to the MUTABLE default. Write the
  // "MUTABLE" default (from KNOWN_DEFAULTS) back explicitly so revert converges.
  'AWS::ECR::Repository\0ImageTagMutability',
  // The same ECR partial-update contract swallows an omitted ImageScanningConfiguration
  // (live-proven on revconv2-hunt 2026-07-14: scan-on-push enabled out of band, `revert`
  // planned a `remove`, Cloud Control reported `reverted: Conv2Repo`, yet
  // `describe-repositories` stayed scanOnPush=true — the ONLY non-converging remove of
  // that six-surface batch; DDB PITR / S3 Versioning / LogGroup RetentionInDays /
  // EventBus LogConfig / Kinesis StreamModeDetails all reconciled via the bare remove).
  // Write the {ScanOnPush:false} default (from KNOWN_DEFAULTS) back explicitly.
  'AWS::ECR::Repository\0ImageScanningConfiguration',
  // SQS: an omitted MaximumMessageSize is NOT reset to the default on a revert patch
  // (live-proven on revert-noop-probe 2026-07-14, #1583: mutated 1048576->262144 out of
  // band, then `revert` planned a `remove`, reported reverted, yet the queue stayed
  // 262144). NON-UNIFORM within SQS: the other four folded scalars (VisibilityTimeout,
  // MessageRetentionPeriod, DelaySeconds, ReceiveMessageWaitTimeSeconds) DO converge via
  // the bare `remove` (live-verified same run), so ONLY MaximumMessageSize needs an
  // explicit set-default write (the 1048576 default from KNOWN_DEFAULTS).
  'AWS::SQS::Queue\0MaximumMessageSize',
  // #1613 (revconv3, live-proven 2026-07-14): SQS also keeps an omitted
  // SqsManagedSseEnabled — an out-of-band SSE DISABLE (a real security downgrade) reverted
  // as a `remove` reports success yet the queue stays unencrypted. Write the `true` default
  // (from KNOWN_DEFAULTS) back explicitly. Still NON-UNIFORM within SQS: the four scalar
  // controls above converge via the bare `remove`.
  'AWS::SQS::Queue\0SqsManagedSseEnabled',
  // #1613: StepFunctions UpdateStateMachine keeps an omitted LoggingConfiguration (an
  // out-of-band Level=ALL enable persisted through a `remove` revert). Write the whole-object
  // OFF default (from KNOWN_DEFAULTS) back explicitly — the Transfer ProtocolDetails
  // whole-object precedent.
  'AWS::StepFunctions::StateMachine\0LoggingConfiguration',
  // #1613: API Gateway keeps an omitted DisableExecuteApiEndpoint on the CC patch (an
  // out-of-band `true` — the default endpoint cut off — persisted through a `remove`
  // revert). Write the `false` default back explicitly.
  'AWS::ApiGateway::RestApi\0DisableExecuteApiEndpoint',
  // #1613: Cognito UpdateUserPoolClient is a full-replace API that nevertheless kept an
  // omitted RefreshTokenValidity (an out-of-band 60-day validity persisted through a
  // `remove` revert). Write the 30 default back explicitly.
  'AWS::Cognito::UserPoolClient\0RefreshTokenValidity',
  // #1689 (2026-07-22): its siblings are the same class — individually live-proven by a
  // stackless CC probe (create pool+client via Cloud Control, OOB-flip both, bare `remove`
  // no-ops each, the explicit `add` of the KNOWN_DEFAULTS values converges both). Write
  // the `true` / `3` defaults back explicitly.
  'AWS::Cognito::UserPoolClient\0EnableTokenRevocation',
  'AWS::Cognito::UserPoolClient\0AuthSessionValidity',
  // barest4 hunt (live-proven 2026-07-14): RUM UpdateAppMonitor keeps an omitted
  // CustomEvents (an out-of-band ENABLED persisted through a `remove` revert — the revert
  // reported "reverted" yet convergence re-read ENABLED). Write the {Status:"DISABLED"}
  // default (from KNOWN_DEFAULTS) back explicitly.
  'AWS::RUM::AppMonitor\0CustomEvents',
  // revconv6 hunt (live-proven 2026-07-22, #1684): the sibling whole-object
  // AppMonitorConfiguration rides the same selective UpdateAppMonitor call and no-ops the
  // bare `remove` identically (an out-of-band SessionSampleRate=0.5 persisted through a
  // revert that reported "reverted"). An explicit CC `add` of the KNOWN_DEFAULTS object
  // converges (CC-probed live), so write the default back explicitly.
  'AWS::RUM::AppMonitor\0AppMonitorConfiguration',
  // gdsets2 hunt (live-proven 2026-07-22, #1687): GuardDuty UpdateFilter keeps an omitted
  // Action (an out-of-band ARCHIVE persisted through a `remove` revert that reported
  // "reverted"). An explicit CC `add /Action "NOOP"` converges (CC-probed live against a
  // CLI-created filter), so write the KNOWN_DEFAULTS 'NOOP' back explicitly.
  'AWS::GuardDuty::Filter\0Action',
  // hunt 2026-08-01 (#1694, stackless CC probes, BOTH types proven individually): the
  // GuardDuty Update{Threat,Trusted}EntitySet handlers keep an omitted ExpectedBucketOwner
  // (an out-of-band foreign owner id — accepted unvalidated by the OOB API — persisted
  // through a bare `remove` that reported SUCCESS); an explicit CC `add` of the caller
  // account id converges. The default is the CONTEXT_ARN_DEFAULTS '{accountId}' placeholder,
  // resolved from opts.identity at plan time (see revertOp).
  'AWS::GuardDuty::ThreatEntitySet\0ExpectedBucketOwner',
  'AWS::GuardDuty::TrustedEntitySet\0ExpectedBucketOwner',
  // barest4/ccpi hunt (live-proven 2026-07-14): ServiceCatalog UpdateTagOption REJECTS the
  // `remove` patch outright ("Active and new value cannot both be null") — the hard-reject
  // flavor of the class (not a silent no-op, a hard error). Write the `true` default (from
  // KNOWN_DEFAULTS) back explicitly.
  'AWS::ServiceCatalog::TagOption\0Active',
  // lattice2 hunt (live-proven 2026-07-15): the VpcLattice UpdateResourceConfiguration
  // handler IGNORES an omitted AllowAssociationToSharableServiceNetwork — an out-of-band
  // `false` persisted through a `remove` revert (reported "reverted", convergence re-read
  // false), while an explicit CC `add …: true` patch converges. Write the `true` default
  // (from KNOWN_DEFAULTS) back explicitly.
  'AWS::VpcLattice::ResourceConfiguration\0AllowAssociationToSharableServiceNetwork',
  // misspack hunt (live-proven 2026-07-15, each property individually): the Backup
  // UpdateRestoreTestingPlan handler IGNORES an omitted StartWindowHours AND an omitted
  // ScheduleExpressionTimezone — an out-of-band 12 / America/New_York persisted through a
  // `remove` revert (reported "reverted", convergence re-read the mutated value), while an
  // explicit CC `add` patch converges. Write the 24 / Etc/UTC defaults (from
  // KNOWN_DEFAULTS) back explicitly.
  'AWS::Backup::RestoreTestingPlan\0StartWindowHours',
  'AWS::Backup::RestoreTestingPlan\0ScheduleExpressionTimezone',
  // attach2 hunt (live-proven 2026-07-15): the EC2 TransitGatewayAttachment handler
  // IGNORES an omitted Options — an out-of-band DnsSupport=enable persisted through a
  // `remove` revert (reported "reverted", convergence re-read enable), while an explicit
  // CC `add` patch of the whole creation-default object converges. Write the Options
  // default (from KNOWN_DEFAULTS) back explicitly.
  'AWS::EC2::TransitGatewayAttachment\0Options',
  // Lambda UpdateFunctionUrlConfig IGNORES an omitted InvokeMode (live-proven on
  // revert-noop-probe 2026-07-14, #1583: a URL flipped BUFFERED->RESPONSE_STREAM out of
  // band, then `revert` planned a `remove`, reported reverted, yet the URL stayed
  // RESPONSE_STREAM). Write the "BUFFERED" default (from KNOWN_DEFAULTS) back explicitly.
  'AWS::Lambda::Url\0InvokeMode',
  // RolesAnywhere UpdateProfile IGNORES an omitted DurationSeconds (live-proven follow-up to
  // the #619 fold: a profile's session duration changed out of band to 7200, then
  // `revert --remove-unrecorded` planned a `remove`, reported reverted, yet live `get-profile`
  // stayed 7200). Write the 3600 default (from KNOWN_DEFAULTS) back explicitly so revert
  // converges. (Contrast AWS::Bedrock::Agent IdleSessionTTLInSeconds, verified same session to
  // CONVERGE via a plain `remove` — UpdateAgent re-materializes the 600 default on omit — so it
  // needs NO entry here.)
  'AWS::RolesAnywhere::Profile\0DurationSeconds',
  // RolesAnywhere ignores an omitted AttributeMappings on update the same way (live-proven:
  // an out-of-band put-attribute-mapping changed x509Subject *->CN, then `revert` planned a
  // `remove`, which the provider reported reverted yet left the live mapping CN). Write the
  // whole default attribute-mapping array (from KNOWN_DEFAULTS) back explicitly so revert
  // converges — the whole-array-valued twin of DurationSeconds above.
  'AWS::RolesAnywhere::Profile\0AttributeMappings',
  // EC2 ModifySubnetAttribute IGNORES an omitted EnableDns64 (live-proven on a dual-stack
  // VPC 2026-07-08: EnableDns64 flipped `true` out of band, then `revert` planned a `remove`,
  // Cloud Control reported the update applied, yet `describe-subnets` stayed `True` — the
  // revert looped forever, #651). The subnet's `EnableDns64` default is the plain constant
  // `false`, but it folds `atDefault` via the CFn SCHEMA default (not KNOWN_DEFAULTS), so the
  // set-default value comes from REVERT_SET_DEFAULT_VALUES below rather than KNOWN_DEFAULTS.
  // Sibling undeclared subnet attributes hit by the same EC2 ModifySubnetAttribute
  // omit-is-ignored no-op the #651 issue flagged — each folds `atDefault` from
  // KNOWN_DEFAULTS (AWS::EC2::Subnet), so writing that default explicitly converges
  // where a `remove` silently no-ops.
  //   - PrivateDnsNameOptionsOnLaunch: LIVE-VERIFIED 2026-07-08 on a dual-stack VPC —
  //     enabled a resource-name DNS record out of band, `revert`'s `remove` left it
  //     unchanged ("1 drift(s) remain"), the set-default (whole default object)
  //     converges (CLEAN after revert). This is the object-valued twin of EnableDns64.
  //   - AssignIpv6AddressOnCreation: CDK DECLARES it on every dual-stack subnet, so it is
  //     not reachable as undeclared drift through CDK (a declared revert already
  //     converges); this entry defensively covers the raw-CFn case where the attribute is
  //     left undeclared and flipped out of band — same provider omit-no-op, same fix.
  //   - Ipv6Native is create-only (not settable by ModifySubnetAttribute), so it cannot
  //     drift out of band and needs no revert entry — it folds fine as `atDefault`.
  'AWS::EC2::Subnet\0AssignIpv6AddressOnCreation',
  'AWS::EC2::Subnet\0PrivateDnsNameOptionsOnLaunch',
  'AWS::EC2::Subnet\0EnableDns64',
  // The #651 EC2 Modify*Attribute silent-no-op class through its siblings (#1366): each
  // of these mutable attributes is set by a one-attribute-per-call Modify*Attribute API
  // (ModifyVpcAttribute / ModifyInstanceAttribute / ModifyNetworkInterfaceAttribute), the
  // exact contract #651 live-proved for Subnet EnableDns64 — a `remove` revert drops the
  // property from the desired model, the CC patch carries no op for that attribute, the
  // handler never issues the Modify*Attribute call, and the live value persists though CC
  // reports SUCCESS (revert loops forever). Each already folds `atDefault` from the
  // top-level KNOWN_DEFAULTS (VPC EnableDnsSupport:true, Instance/ENI SourceDestCheck:true,
  // Instance InstanceInitiatedShutdownBehavior:'stop'), so writing that default explicitly
  // converges. SourceDestCheck:false is a security-relevant OOB flip (turns the interface
  // into a forwarding/NAT pivot) — detected by the equality gate but silently unrevertable
  // without the explicit write.
  'AWS::EC2::VPC\0EnableDnsSupport',
  'AWS::EC2::NetworkInterface\0SourceDestCheck',
  'AWS::EC2::Instance\0SourceDestCheck',
  'AWS::EC2::Instance\0InstanceInitiatedShutdownBehavior',
  // #1544: the one-shot ModifyInstanceMetadataOptions family — a bare `remove` of an
  // out-of-band undeclared MetadataOptions change is a silent no-op (live-proven on
  // CdkrdHunt0713bImds: an IMDSv2 downgrade to HttpTokens:"optional" was DETECTED but the
  // revert reported success while the live value persisted — a security regression cdkrd
  // could see but not fix). Write the KNOWN_DEFAULTS whole-object constant (the AL2023
  // secure defaults: tokens required, hop limit 2, IPv6/tags disabled, endpoint enabled)
  // back explicitly. An account whose ec2:modify-instance-metadata-defaults overlay (#1070)
  // differs from the constant gets the HARDENED constant written and the residual delta
  // SURFACES on the post-revert check (visible + recordable, never a silent wrong state).
  'AWS::EC2::Instance\0MetadataOptions',
  // EC2 ModifyClientVpnEndpoint is a SELECTIVE-update API routed through an SDK writer
  // (CLIENT_VPN_SCALAR_PARAMS): a `remove` deletes the key from the desired model, the
  // writer skips the now-undefined param, and nothing is sent — Cloud Control-style
  // "converge on omit" never applies (#912). Write the KNOWN_DEFAULTS defaults back
  // explicitly so an out-of-band change converges. VpnPort (443),
  // DisconnectOnSessionTimeout (true), and SessionTimeoutHours (24) pull their values
  // from KNOWN_DEFAULTS. SplitTunnel folds `atDefault` as a trivial-empty `false` (no
  // KNOWN_DEFAULTS value), so an OOB `true` is otherwise unrevertable — its `false`
  // default comes from REVERT_SET_DEFAULT_VALUES below, the EnableDns64 pattern.
  'AWS::EC2::ClientVpnEndpoint\0VpnPort',
  'AWS::EC2::ClientVpnEndpoint\0DisconnectOnSessionTimeout',
  'AWS::EC2::ClientVpnEndpoint\0SessionTimeoutHours',
  'AWS::EC2::ClientVpnEndpoint\0SplitTunnel',
  // DocDB ModifyDBCluster / ModifyDBInstance are SELECTIVE-update APIs routed through SDK
  // writers whose allowlists include these props: a `remove` empties the desired model and
  // the writer sends nothing (`if (!any) return`) — a silent no-op (#912). Write the
  // KNOWN_DEFAULTS defaults back explicitly. Port (27017) and BackupRetentionPeriod (1)
  // pull from KNOWN_DEFAULTS; DeletionProtection folds `atDefault` as trivial-empty `false`
  // (no KNOWN_DEFAULTS value — an OOB `true` is a real blocking mutation), so its `false`
  // default comes from REVERT_SET_DEFAULT_VALUES below. DBInstance CACertificateIdentifier
  // ('rds-ca-rsa2048-g1') pulls from KNOWN_DEFAULTS (explicit write reboots the instance
  // with ApplyImmediately).
  'AWS::DocDB::DBCluster\0Port',
  'AWS::DocDB::DBCluster\0BackupRetentionPeriod',
  'AWS::DocDB::DBCluster\0DeletionProtection',
  'AWS::DocDB::DBInstance\0CACertificateIdentifier',
  // OpenSearch UpdateDomainConfig is a documented SELECTIVE API routed through an SDK
  // writer (OS_UPDATABLE_OPTIONS): a `remove` makes the option undefined, the writer omits
  // it, and the API fired with only {DomainName} is a successful no-op (#912) — omit can
  // NEVER converge, only an explicit set-default can. All four fold `atDefault` from the
  // top-level KNOWN_DEFAULTS, so the set-default value comes from there. (DeploymentStrategyOptions
  // is additionally absent from OS_UPDATABLE_OPTIONS — the writer allowlist gap #804 does
  // not name — so its convergence still depends on that writer table; this entry ensures
  // revert PLANS the correct set-default rather than a bare `remove`.)
  'AWS::OpenSearchService::Domain\0SnapshotOptions',
  'AWS::OpenSearchService::Domain\0AdvancedOptions',
  'AWS::OpenSearchService::Domain\0IPAddressType',
  'AWS::OpenSearchService::Domain\0DeploymentStrategyOptions',
  // EKS `update-cluster-config` REJECTS an endpoint patch that omits either access flag
  // ("The new template must include all the properties specified in the previous template,
  // property EndpointPrivateAccess missing" — live-proven on Cdkrd660EksRevertVerify). So a
  // bare `remove` of an out-of-band `EndpointPrivateAccess=true` fails the WHOLE patch, taking
  // the paired `EndpointPublicAccess` set-default (from KNOWN_DEFAULT_PATHS) down with it and
  // reverting NOTHING. Plan an explicit set-default to the `false` default (via
  // REVERT_SET_DEFAULT_VALUES — it folds `atDefault` as trivial-empty, so no KNOWN_DEFAULTS
  // source) so the patch carries both flags and converges to {public:true, private:false}.
  'AWS::EKS::Cluster\0ResourcesVpcConfig.EndpointPrivateAccess',
  // #660 item 1 revert follow-up to #1520: the restore-risk version-upgrade booleans
  // (AutoMinorVersionUpgrade / AllowVersionUpgrade) are now DETECTED when disabled out of band
  // (MEANINGFUL_WHEN_OFF), but their update APIs KEEP the existing value on an omitted flag, so a
  // bare `remove` revert is a silent no-op — `check` flags the disable yet `revert` can't fix it.
  // The modify APIs (modify-db-instance / modify-db-cluster / modify-cache-cluster /
  // modify-replication-group / update-cluster (MemoryDB) / modify-cluster (Redshift)) only change
  // a flag when it is PRESENT in the request, so write the `true` default (from KNOWN_DEFAULTS)
  // back explicitly. Live-proven on RDS::DBInstance (Cdkrd660RevertVerify): pre-fix `revert` bare
  // `remove` reported success yet the live value stayed false; post-fix the set-default `add true`
  // converges. The set-default value resolves from KNOWN_DEFAULTS (the same `true` pin that folds
  // the clean read atDefault) — no REVERT_SET_DEFAULT_VALUES entry needed.
  'AWS::RDS::DBInstance\0AutoMinorVersionUpgrade',
  // #1541: ModifyDBInstance keeps the existing value for ANY omitted property — the same
  // selective-modify semantics as the #660 upgrade booleans above, live-proven beyond them
  // on CdkrdHunt0713RdsMariadb (us-east-1, 2026-07-13): an out-of-band undeclared
  // BackupRetentionPeriod 1->3 survived a bare-`remove` revert that reported success (the
  // convergence re-read flagged it NOT reverted); with this entry the set-default `add 1`
  // (from KNOWN_DEFAULTS) converges — live re-verified to 1.
  'AWS::RDS::DBInstance\0BackupRetentionPeriod',
  // #1588: the remaining folded ModifyDBInstance siblings flagged as expected twins by the
  // #1541 note — each now live-proven on Cdkrd1588Verify (us-east-1, 2026-07-14, a barest
  // db.t3.medium mariadb with every twin left UNDECLARED). For each: an out-of-band enable
  // (MultiAZ false->true, EnablePerformanceInsights false->true, MonitoringInterval 0->60,
  // CopyTagsToSnapshot false->true) or CA swap (CACertificateIdentifier
  // rds-ca-rsa2048-g1 -> rds-ca-rsa4096-g1) was DETECTED (appeared-since-record, post-#1586)
  // yet survived a bare-`remove` revert (the live value persisted unchanged) — the
  // ModifyDBInstance selective-modify keeps the existing value for an omitted property (the
  // pre-fix binary's convergence re-read flagged it NOT reverted). With these entries the
  // set-default `add <default>` (all sourced from KNOWN_DEFAULTS: false / false / 0 / false /
  // rds-ca-rsa2048-g1) converges — each live re-verified back to its default.
  'AWS::RDS::DBInstance\0MultiAZ',
  'AWS::RDS::DBInstance\0EnablePerformanceInsights',
  'AWS::RDS::DBInstance\0MonitoringInterval',
  'AWS::RDS::DBInstance\0CopyTagsToSnapshot',
  'AWS::RDS::DBInstance\0CACertificateIdentifier',
  // #1710 (stackless CC probes 2026-08-02): after an OOB modify-volume gp2->gp3, the bare
  // `remove /VolumeType` reports SUCCESS with the live value unchanged (silent no-op).
  // The set-default `add gp2` (from KNOWN_DEFAULTS) converges ONLY with the companion
  // Iops/Throughput removes (REVERT_COMPANION_REMOVES below) riding the same patch — the
  // naive add alone is rejected while the gp3 echoes remain in the model ("The parameter
  // iops is not supported for gp2 volumes"). The combined patch live-converged.
  'AWS::EC2::Volume\0VolumeType',
  'AWS::RDS::DBCluster\0AutoMinorVersionUpgrade',
  'AWS::Neptune::DBInstance\0AutoMinorVersionUpgrade',
  'AWS::ElastiCache::CacheCluster\0AutoMinorVersionUpgrade',
  'AWS::ElastiCache::ReplicationGroup\0AutoMinorVersionUpgrade',
  'AWS::MemoryDB::Cluster\0AutoMinorVersionUpgrade',
  'AWS::Redshift::Cluster\0AllowVersionUpgrade',
  // #1532: DAX has no ResetParameterGroup API, so a `remove` revert of an out-of-band
  // parameter change is un-expressible (the SDK writer throws). The engine defaults ARE a
  // stable constant (KNOWN_DEFAULTS: query/record TTL 300000), so write them back explicitly
  // — UpdateParameterGroup applies a set op fine; only the unset state is inexpressible.
  // Live-proven 2026-07-12: an out-of-band query-ttl-millis=60000 was detected but the
  // `remove` revert failed with "cannot be cleared"; the set-default write converges.
  'AWS::DAX::ParameterGroup\0ParameterNameValues',
  // #1567: the ApiGatewayV2 Response-type update handlers keep an omitted
  // *SelectionExpression — a bare `remove` revert of an out-of-band expression reports
  // SUCCESS yet the live value persists (live-proven on a WebSocket API 2026-07-13:
  // TemplateSelectionExpression "200" and ModelSelectionExpression "huntexpr" both survived
  // a `remove`). Writing an explicit empty string clears the value to null (also
  // live-proven), so revert as a set-'' — the value comes from REVERT_SET_DEFAULT_VALUES
  // (the fields default to ABSENT, so KNOWN_DEFAULTS has no source).
  'AWS::ApiGatewayV2::IntegrationResponse\0TemplateSelectionExpression',
  'AWS::ApiGatewayV2::RouteResponse\0ModelSelectionExpression',
  // #1585: the same ApiGatewayV2 omit-ignored update family, live-proven on
  // revert-noop-probe2 2026-07-14. UpdateApi keeps an omitted DisableExecuteApiEndpoint
  // (flipped false->true out of band, a `remove` revert reported reverted yet
  // `get-api` stayed true) and UpdateRoute keeps an omitted AuthorizationType (flipped
  // NONE->AWS_IAM, `remove` reverted yet `get-route` stayed AWS_IAM). Write their
  // KNOWN_DEFAULTS defaults (false / "NONE") back explicitly so revert converges.
  // (Contrast AWS::Lambda::EventSourceMapping Enabled, verified same run to CONVERGE via
  // a bare `remove` — UpdateEventSourceMapping re-enables on omit — so it needs NO entry.)
  'AWS::ApiGatewayV2::Api\0DisableExecuteApiEndpoint',
  'AWS::ApiGatewayV2::Route\0AuthorizationType',
  // Kinesis RetentionPeriodHours is changed only by the dedicated
  // Increase/DecreaseStreamRetentionPeriod APIs — the Cloud Control Stream update handler
  // ignores an OMITTED RetentionPeriodHours, so a bare `remove` revert of an out-of-band
  // retention increase is a silent no-op (live-proven 2026-07-13: an out-of-band
  // increase-stream-retention-period to 48 was detected but the `remove` revert left the
  // live value at 48). Writing the KNOWN_DEFAULTS default (24) explicitly makes the handler
  // call DecreaseStreamRetentionPeriod and converge. (Contrast Events::Rule State, whose CC
  // handler DOES re-enable on an omitted State — proven in the same fixture — so it needs no
  // entry here.)
  'AWS::Kinesis::Stream\0RetentionPeriodHours',
  // #1619 (batch 5, live-proven on revconv4-hunt 2026-07-14): four more omit-ignored
  // update handlers — a bare `remove` revert of an out-of-band change reported SUCCESS
  // yet the convergence re-read showed the live value unchanged. Write each
  // KNOWN_DEFAULTS default back explicitly:
  // - ECS UpdateCluster keeps an omitted Settings list (containerInsights enabled out of
  //   band survived a `remove`); default [{containerInsights, disabled}].
  // - CloudWatch CompositeAlarm ActionsEnabled: worse than omit-ignored — the CC handler
  //   ignores even an EXPLICIT `add /ActionsEnabled true` patch (probed live), so this
  //   set-default alone cannot converge it; the op routes to the SDK_PROP_WRITERS
  //   Enable/DisableAlarmActions writer (writers.ts), which consumes the explicit value.
  // - API Gateway's RestApi handler keeps an omitted ApiKeySourceType (an AUTHORIZER flip
  //   survived); default 'HEADER'.
  // - Glue UpdateCrawler keeps an omitted SchemaChangePolicy (a LOG/LOG flip survived);
  //   default {UPDATE_IN_DATABASE, DEPRECATE_IN_DATABASE}.
  // (Controls proven to CONVERGE via the bare `remove` in the same run — no entries needed:
  // CloudWatch Alarm TreatMissingData, AppSync GraphQLApi IntrospectionConfig, Scheduler
  // Schedule ScheduleExpressionTimezone, Pipes Pipe DesiredState.)
  'AWS::ECS::Cluster\0ClusterSettings',
  'AWS::CloudWatch::CompositeAlarm\0ActionsEnabled',
  'AWS::ApiGateway::RestApi\0ApiKeySourceType',
  'AWS::Glue::Crawler\0SchemaChangePolicy',
  // #1623: codebuild:UpdateProject and mediaconvert:UpdateQueue are SELECTIVE modifies
  // (an omitted field keeps its live value), so a bare `remove` of these KNOWN_DEFAULTS-
  // folded scalars is inexpressible — write the defaults (60 / 480 / ACTIVE) explicitly;
  // the ops route to the SDK_WRITERS writers (writers.ts), which consume the values.
  'AWS::CodeBuild::Project\0TimeoutInMinutes',
  'AWS::CodeBuild::Project\0QueuedTimeoutInMinutes',
  'AWS::MediaConvert::Queue\0Status',
]);

// Set-default values for REVERT_SET_DEFAULT_PATHS entries whose default is a plain constant
// that folds `atDefault` via the CFn SCHEMA default rather than KNOWN_DEFAULTS (so it is
// absent from that table). Consulted as a FALLBACK when KNOWN_DEFAULTS carries no value for
// the path — KNOWN_DEFAULTS stays the primary source. Keyed `${resourceType}\0${path}`.
const REVERT_SET_DEFAULT_VALUES: Record<string, unknown> = {
  'AWS::EC2::Subnet\0EnableDns64': false,
  // ClientVpnEndpoint SplitTunnel and DocDB DBCluster DeletionProtection both fold
  // `atDefault` as a trivial-empty `false` (no KNOWN_DEFAULTS value source), so their
  // revert set-default value is the plain constant `false` here — the EnableDns64 pattern.
  'AWS::EC2::ClientVpnEndpoint\0SplitTunnel': false,
  'AWS::DocDB::DBCluster\0DeletionProtection': false,
  // EKS ResourcesVpcConfig.EndpointPrivateAccess folds `atDefault` as trivial-empty `false`
  // (no KNOWN_DEFAULTS source); its revert set-default value is the plain constant `false` so
  // the endpoint patch keeps both access flags (EKS rejects a partial endpoint update).
  'AWS::EKS::Cluster\0ResourcesVpcConfig.EndpointPrivateAccess': false,
  // #1567: an explicit '' clears an ApiGatewayV2 *SelectionExpression the provider refuses
  // to reset on absence (both fields default to absent — no KNOWN_DEFAULTS source).
  'AWS::ApiGatewayV2::IntegrationResponse\0TemplateSelectionExpression': '',
  'AWS::ApiGatewayV2::RouteResponse\0ModelSelectionExpression': '',
  // #1736: CodeDeploy UpdateDeploymentGroup keeps an omitted LoadBalancerInfo (the same
  // keep-omitted contract as DeploymentConfigName/DeploymentStyle), so the `remove` a
  // revert plans for an out-of-band traffic-control attach leaves the target group stuck.
  // The default is absent (no KNOWN_DEFAULTS source); the explicit empty
  // TargetGroupInfoList write detaches it — CC-patch-proven live (cdstyle-hunt
  // 2026-08-09: `loadBalancerInfo` read back null afterwards).
  'AWS::CodeDeploy::DeploymentGroup\0LoadBalancerInfo': { TargetGroupInfoList: [] },
};

/**
 * #1072 — the staleness WATCH-LIST for REVERT_SET_DEFAULT_PATHS entries whose set-default
 * WRITE value is a MOVING AWS default (a create-time default AWS advances over time), not a
 * stable constant. Failure mode: when AWS moves the default and our pin lags, reverting an
 * undeclared out-of-band change WRITES yesterday's default to AWS — and because the written
 * value still equals the (also-stale) fold pin, the post-revert `check` folds it `atDefault`
 * and reports CLEAN, so the wrong write is INVISIBLE. For a security-typed path that is a
 * silent DOWNGRADE write (e.g. an old TLS policy). Unlike a fold-only pin (whose rot
 * self-surfaces as a returning first-run FP via the #581 note), a revert-write pin's rot is
 * NOT self-surfacing — hence this explicit list.
 *
 * This is a REVIEW artifact, not a runtime check (staleness can only be confirmed against
 * live AWS): the guard test `revert-pin-staleness-1072` asserts every key here is a real
 * REVERT_SET_DEFAULT_PATHS entry (so a rename/removal of a pin can't silently drop it from
 * tracking) and that the resolved write value still matches. RE-VERIFY CADENCE: re-check each
 * `value` against a fresh live deploy on the noted `moveAxis` at least quarterly, and
 * whenever AWS announces a move; bump `lastVerified` when confirmed. Fold-only moving pins
 * (ApiGateway RestApi SecurityPolicy, Logs::Delivery RecordFields, Cognito IdP token_url,
 * EKS SupportType, Bedrock Guardrail tier configs) live in noise.ts / KNOWN_DEFAULT_PATHS and
 * are self-surfacing (failure mode 1) — tracked there, not here.
 */
export interface MovingRevertPin {
  value: unknown; // the current pinned write value (must equal the KNOWN_DEFAULTS/VALUES source)
  lastVerified: string; // ISO date the value was last confirmed against a fresh live deploy
  moveAxis: string; // why/how AWS may move this default (what to watch for)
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
  // #1588: RDS::DBInstance CACertificateIdentifier is now a revert-write pin (added to
  // REVERT_SET_DEFAULT_PATHS). Same moving default as the DocDB twin above — AWS advanced the
  // default RDS server CA before (rds-ca-2019 -> rds-ca-rsa2048-g1) and will again, so track
  // its staleness here (a revert-write pin's rot is not self-surfacing).
  'AWS::RDS::DBInstance\0CACertificateIdentifier': {
    value: 'rds-ca-rsa2048-g1',
    lastVerified: '2026-07-14',
    moveAxis:
      'RDS rotates the default server CA on a published schedule; a bump makes revert write a superseded CA identifier (reboots the instance onto an old cert). Live-confirmed rds-ca-rsa2048-g1 is the fresh-instance default (us-east-1, 2026-07-14).',
  },
};

/**
 * A nested undeclared value (a live sub-key inside a declared object, R96/R98) — a dotted
 * path (`Conf.Destination`) or an identity-keyed array element (`Prop[<id>].sub`). Pure +
 * exported. Detected by PATH SHAPE, not just `Finding.nested`: a baseline value removed
 * since record is reconstructed without the flag but keeps its nested path. A top-level
 * undeclared path is a single key (no '.'/'[').
 */
export function isNestedUndeclared(f: Finding): boolean {
  return (
    f.tier === 'undeclared' && (Boolean(f.nested) || f.path.includes('.') || f.path.includes('['))
  );
}

/**
 * Of the nested undeclared values, the ones revert genuinely CANNOT target: an ARRAY
 * ELEMENT path (it contains a `[<id>]`/`[<index>]` bracket). `toPointer` builds an RFC6902
 * pointer by splitting on '.', so a bracket survives as a literal segment (`/Prop[<id>]/sub`)
 * that addresses a key named `Prop[<id>]`, not the array element — the patch is malformed
 * (the same reason R78 abandoned index-based array patches). A PURE-DOTTED nested path
 * (`Environment.Variables.<key>` free-form map keys, or a sub-field of a declared object)
 * IS a valid pointer that Cloud Control applies read-modify-write — proven live removing an
 * out-of-band Lambda env var — so it stays revertable. That INCLUDES a MAP-shaped tag key
 * (`Tags.<key>`, e.g. AWS::SSM::Parameter): a single-key `remove /Tags/<key>` is proven live
 * to succeed AND leave the live `aws:*` managed tags untouched (Cloud Control's read-modify-
 * write keeps every other key, so the provider never untags the managed ones — no rewrite
 * needed). A LIST-shaped tag element (`Tags[<id>].sub`) stays barred by the bracket rule.
 * Pure + exported so the action picker offers `revert` exactly where revert can run.
 */
export function isUnrevertableNested(f: Finding): boolean {
  return isNestedUndeclared(f) && f.path.includes('[');
}

// #1745: an ELB attribute-bag element path (`LoadBalancerAttributes[<key>]` /
// `TargetGroupAttributes[<key>]` / `ListenerAttributes[<key>]`). Unlike a generic
// nested array element (unpatchable via a flat RFC6902 pointer), the bags have a
// PER-KEY SDK writer (R78 `attributeKey` ops) and a curated per-key default table, so
// an undeclared bag element IS revertable when both resolve — see the bar exemption
// and the revertOp branch.
export function elbAttributeBagElementOf(
  f: Pick<Finding, 'resourceType' | 'path'>
): { prop: string; key: string } | undefined {
  const bag = ELB_ATTRIBUTE_BAGS[f.resourceType];
  if (!bag || !f.path.startsWith(`${bag}[`) || !f.path.endsWith(']')) return undefined;
  const key = f.path.slice(bag.length + 1, -1);
  return key ? { prop: bag, key } : undefined;
}

// An out-of-band ManagedPolicy attachment member (a live-only `Roles[x]`/`Users[x]`/
// `Groups[x]` — the union, surfaced as nested undeclared). Unlike a generic nested
// undeclared value, this one HAS a precise, flat SDK op to undo it (DetachX-Policy by
// member), so writeIamManagedPolicy can revert it exactly — it is NOT subject to the
// "nested undeclared is record-only" bar (which exists because a flat patch can't
// safely target a deep sub-field). Removal still requires --remove-unrecorded like any
// unrecorded undeclared value (the unrecorded guard below), so it never auto-detaches.
export function isManagedPolicyAttachmentMember(f: Finding): boolean {
  return (
    f.tier === 'undeclared' &&
    f.resourceType === 'AWS::IAM::ManagedPolicy' &&
    /^(Roles|Users|Groups)\[.+\]$/.test(f.path)
  );
}

// A nested finding path a type-specific SDK writer can revert PRECISELY (SDK_NESTED_WRITERS) —
// e.g. an ApiGateway Method's Integration.IntegrationResponses[<sc>].SelectionPattern. Like
// isManagedPolicyAttachmentMember, it lifts the path off the "nested undeclared is
// record-only" bar (which exists only because a flat RFC6902 patch can't target a deep
// sub-field) and routes it to the writer instead of Cloud Control.
export function isNestedSdkWritable(f: Finding): boolean {
  return SDK_NESTED_WRITERS[f.resourceType]?.match(f.path) ?? false;
}

export interface PatchOp {
  op: 'add' | 'remove';
  path: string; // RFC6902 JSON pointer into the resource Properties model
  value?: unknown;
  // the finding's CURRENT live value, for property-scoped SDK writers that revert
  // per entry (e.g. IAM Role inline Policies). Never serialized to Cloud Control
  // (toPatchDocument picks op/path/value only).
  prior?: unknown;
  // R78: the Key of a changed attribute inside an ELB attribute bag. Set only for
  // attribute-bag findings; the SDK writer sends `{Key, Value: value}` via
  // ModifyLoadBalancerAttributes. Never serialized to Cloud Control.
  attributeKey?: string;
  // #967: a CONTRACT op — plumbing that exists ONLY to keep the Cloud Control patch
  // valid (e.g. a null-array-husk strip, #641), NOT a revert the user chose. It
  // corresponds to no finding, so it is NEVER offered as a standalone selectable row
  // in the interactive multiselect and is NOT counted as user intent — it rides along
  // an item only while that item still carries ≥1 real (non-contract) op. The KEY
  // invariants: a real revert op can never be sent without its coupled contract op, and
  // a contract op can never be sent alone as a user-chosen write.
  contract?: boolean;
  // #2005: a CONTRACT op that is nonetheless a real AWS write the plan must NAME (an implied
  // write of an atomic group transition — the subnet group, the master password re-send).
  // Listed in the printed plan; still never a selectable row and never sent alone.
  listed?: boolean;
  // #2005: on an atomic group item's trigger op — the item's COMPLETE op-path set as planned.
  // The writer refuses when any is missing (a partial selection must not shrink the write).
  atomicPaths?: string[];
  human: string; // one-line description for the plan display
}

// #967: a CONTRACT op is plumbing that keeps the CC patch valid (a null-husk strip),
// NOT a revert the user chose. The interactive multiselect must neither offer it as a
// standalone selectable row nor count it as user intent — it rides an item only while
// that item still carries a real (non-contract) op. Threaded as a predicate (not a
// fragile path-string match) so any future contract-classed op is covered by tagging it.
export function isContractOp(op: PatchOp): boolean {
  return op.contract === true;
}

export interface RevertItem {
  logicalId: string;
  displayId: string; // construct path or logical id
  resourceType: string;
  physicalId: string;
  // cc = Cloud Control UpdateResource; sdk = type-specific SDK writer;
  // delete = Cloud Control DeleteResource (revert of an `added` out-of-band resource).
  kind: 'cc' | 'sdk' | 'delete';
  ops: PatchOp[]; // for `delete`: a single pseudo-op carrying the human label (never serialized)
  // #853: the RAW live model (read.live, pre-normalize) for this resource, attached to cc-kind
  // items so toPatchDocument sources an index-bearing `test` op's value from the raw domain CC
  // evaluates against — NOT the canonicalized `op.prior` (= f.actual), which mismatches CC's raw
  // model whenever normalization transformed the tested subtree (sorted id arrays, canonicalized
  // policy docs, base64-decoded WAF SearchString). Never serialized to Cloud Control.
  liveRaw?: Record<string, unknown>;
}

export interface NotRevertable {
  displayId: string;
  resourceType: string;
  path: string;
  reason: string;
}

// Keys (`logicalId\0path`) of the GetTemplate-masked readGap findings classify demoted
// (#1341) — the positive record of WHERE the declared template carries `?`-masked
// non-ASCII text. Used to refuse a whole-array revert whose declared array contains such
// a masked element: the finding's own desired/actual pair can't reveal it (desired is
// the whole array, actual just the edited leaf), but a sibling masked readGap UNDER the
// same array path proves the write would stamp `?`s over intact live text. Exported so
// stack-actions can compute the keys over the FULL reconciled findings and pass them via
// RevertOptions.maskReadGapKeys — the interactive per-finding flow narrows the plan
// input to the picked findings only, which never include (unpickable) readGaps.
export function maskReadGapKeysOf(findings: readonly Finding[]): Set<string> {
  const keys = new Set<string>();
  for (const f of findings) {
    if (f.tier === 'readGap' && f.note === GETTEMPLATE_MASK_NOTE) {
      keys.add(`${f.logicalId}\0${f.path}`);
    }
  }
  return keys;
}

// Does the DECLARED (desired) value carry a GetTemplate non-ASCII `?`-mask anywhere,
// judged against the intact live value? A declared drift whose desired came from
// GetTemplate with non-ASCII text masked to `?` (and no local-synth recovery — see
// desired/recover-nonascii.ts) can still surface when a GENUINE edit exists alongside
// the masks (a mask-ONLY difference is demoted to readGap in classify and never reaches
// the plan). Writing that desired back would fix the edited leaf but CORRUPT every
// masked leaf — stamping literal `?` runs over the live non-ASCII text — so the plan
// must refuse it. Walk desired and live in parallel and report true when ANY aligned
// string-leaf pair is a mask (isCfnTemplateNonAsciiMask: exact ASCII skeleton + length,
// >=1 non-ASCII — a legit literal `?` never matches an ASCII live value); when both
// leaves are JSON documents (an SFN DefinitionString, a JSON-string prop), parse and
// walk INSIDE them, since the masked leaf hides within the encoded text. Structurally
// divergent branches (the genuine edit) simply don't align — fail-open by design: a
// masked leaf whose OWN text was also edited is undetectable in principle (the intact
// declared text is unrecoverable), and blocking must only fire on positive evidence.
// Unlike the #1225 write-time guard this compares f.desired vs f.actual — BOTH from
// classify's one normalized domain, never a fresh live read — so there is no
// writer-shape mismatch to false-abort on (the trap that sank #1225 → revert #1243).
export function hasGetTemplateMaskedLeaf(desired: unknown, live: unknown): boolean {
  if (typeof desired === 'string' && typeof live === 'string') {
    if (isCfnTemplateNonAsciiMask(desired, live)) return true;
    // Not mask-aligned as raw strings — if both encode JSON documents, the mask may sit
    // on a leaf inside them (alongside a genuine edit that broke whole-string alignment).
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

// A bare `null` array ELEMENT is a service read artifact (S3 echoes `TagFilters: [null]`
// inside every prefix-scoped IntelligentTiering / Metrics config element that declares no
// tag filter — #641). It is stripped from the DIFF view (cc-api-strip, symptom 1), but a
// Cloud Control revert of ANY property on the same resource sends an RFC6902 patch that CC
// applies to its OWN server-side model — which still contains the husk — and the provider's
// update validation then REJECTS the null element ("expected type JSONObject, found Null"),
// FAILING the revert of the unrelated property (#641 symptom 2). Emit `remove` ops that drop
// the husk from CC's model too. Restricted to a PURE-null array (every element null): remove
// the WHOLE property (absent = valid, and it dodges any minItems constraint an empty `[]`
// would trip). A pure-null array usually sits under an OBJECT key (`.../TagFilters`), whose
// remove never shifts an array index — but it can ALSO be an ARRAY ELEMENT itself
// (`{ Rules: [[null], [null], { Keep: 1 }] }` -> `/Rules/0`, `/Rules/1`), whose remove IS
// positional: RFC6902 `remove` splices the array, so applying `/Rules/0` first shifts every
// later index left and `/Rules/1` would then delete the real-data element (#968). Every op
// emitted here removes a DISJOINT pure-null subtree (the walk returns without recursing once
// a pure-null array is found, so no op is an ancestor of another), so sorting them into
// DESCENDING document order makes each remove address a position at or after every op still
// to be applied — removing it can never shift a not-yet-applied array index. This keeps the
// ops safe to prepend to the real revert op AND safe among themselves. A REAL out-of-band
// edit produces non-null objects (a mixed array is left untouched — not the observed husk
// shape), so detection and legitimate reverts are unaffected.
function nullHuskRemovalOps(model: Record<string, unknown>): PatchOp[] {
  const ops: PatchOp[] = [];
  const walk = (value: unknown, pointer: string): void => {
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every((v) => v === null || v === undefined)) {
        if (pointer !== '')
          ops.push({
            op: 'remove',
            path: pointer,
            // #967: contract plumbing, not a user-chosen revert — never independently
            // selectable in the interactive multiselect, never counted as user intent.
            contract: true,
            human: `strip null array husk at ${pointer}`,
          });
        return; // a pure-null array has no non-null children to recurse into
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

// #1752: GuardDuty Detector patch shape — the UpdateDetector CC handler rejects EVERY
// patch on a current-era detector unless the write model satisfies two exclusivity rules
// (all three legs live-proven by stackless CC probes, 2026-08-11):
//   1. the Features echo carries BOTH the deprecated EKS_RUNTIME_MONITORING and its
//      successor RUNTIME_MONITORING → "cannot be provided in the same request" — the
//      deprecated element must be REMOVED from the model;
//   2. the model carries BOTH the (derived-view) DataSources echo and Features → "both
//      data sources and features were provided. You can provide only one" — the
//      DataSources block must be REMOVED from the model (it is a projection of Features;
//      dropping it from the WRITE model changes no live state);
//   3. consequently a revert op targeting /DataSources/... can never be written on that
//      side — it must be TRANSLATED to the equivalent Features Status write
//      (S3Logs→S3_DATA_EVENTS, Kubernetes.AuditLogs→EKS_AUDIT_LOGS,
//      MalwareProtection→EBS_MALWARE_PROTECTION), after which the live DataSources view
//      follows the feature (probe: S3Logs read back ENABLED).
const GUARDDUTY_DS_FEATURE_BLOCKS: readonly { block: string; feature: string }[] = [
  { block: 'S3Logs', feature: 'S3_DATA_EVENTS' },
  { block: 'Kubernetes', feature: 'EKS_AUDIT_LOGS' },
  { block: 'MalwareProtection', feature: 'EBS_MALWARE_PROTECTION' },
];

// First boolean leaf of a DataSources sub-block ({Enable: b} / {AuditLogs: {Enable: b}} /
// {ScanEc2InstanceWithFindings: {EbsVolumes: b}}) — each block carries exactly one toggle.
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

  // Leg 3: translate /DataSources ops to Features Status writes (original op kept only
  // when no translation is possible — an unobserved shape should fail loudly, not no-op).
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
      // A bare `remove` means return-to-default, and the #1700 creation defaults are
      // all-enabled; an add/replace carries the target toggle inside its value.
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

  // Leg 2: strip the DataSources projection from the write model. Runs after the
  // translated Status writes (ops apply in order; its removal cannot shift /Features
  // indices).
  if (live.DataSources !== undefined && !ops.some((o) => o.path === '/DataSources')) {
    ops.push({
      op: 'remove',
      path: '/DataSources',
      contract: true,
      human: 'DataSources -> remove from the write model (Features projection, #1752)',
    });
  }

  // Leg 1: strip the deprecated-alias feature element — LAST, so no earlier
  // /Features/<i> op sees a shifted index.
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

// Total-order comparator putting two JSON pointers into DESCENDING document order: at the
// first differing segment, larger index / lexically-greater key first (a numeric-vs-numeric
// pair compares numerically so `/Rules/10` sorts before `/Rules/2`); if one pointer is a
// prefix of the other, the deeper one first. Used to order `remove` ops so an earlier op
// never splices an array position out from under a later op (#968).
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

// dotted finding path ("A.B.0.C") -> RFC6902 JSON pointer ("/A/B/0/C"). Split on dots at
// bracket depth 0 ONLY: an identity-keyed array segment `Prop[<id>]` may itself carry a `.`
// in the id — IAM names allow `.` (`svc.deploy`, `john.doe`), a Backup rule name may too —
// and splitting inside the bracket garbled the pointer (`Roles[my/role]` after escaping),
// which then no-op'd the IAM detach (burning a policy version) or threw on a Backup nested
// writer (#748). The bracket content stays in its owning segment so the writers' `\[(.+)\]$`
// parse recovers the full id.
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

// SecurityGroup rule property -> the buildSiblingSgRules side key, for the sibling-rule
// merge below (see RevertOptions.siblingSgRules).
const SG_REVERT_SIDE: Record<string, 'ingress' | 'egress'> = {
  SecurityGroupIngress: 'ingress',
  SecurityGroupEgress: 'egress',
};

export interface RevertOptions {
  // UNRECORDED undeclared values are removed only if this is set. Without it they
  // are reported as notRevertable (a bulk REMOVE of every undecided value that
  // slipped through noise subtraction would be destructive — fail-safe instead).
  removeUnrecorded?: boolean;
  // resourceType -> schema, so create-only property drift is reported as
  // notRevertable up front (an in-place patch would fail at apply time).
  schemas?: Map<string, SchemaInfo>;
  // `logicalId\0path` keys of GetTemplate-masked readGaps (maskReadGapKeysOf) computed
  // over the FULL reconciled findings. buildRevertPlan also collects them from its own
  // input, but the interactive per-finding flow narrows that input to the picked
  // findings (readGaps are unpickable), so the caller passes the full-set keys here.
  maskReadGapKeys?: ReadonlySet<string>;
  // The stack name — used to strip the stack/Stage prefix off each finding's construct path
  // for display (`withinStackPath`), matching what `cdkrd check` shows. Absent (unit calls) =
  // no strip, the full construct path.
  stackName?: string;
  // Rules declared by sibling standalone SecurityGroupIngress/Egress resources, keyed by the
  // SG's physical id. Reverting an AWS::EC2::SecurityGroup's SecurityGroupIngress/Egress is a
  // whole-array Cloud Control replacement; the live SG REFLECTS these sibling-declared rules,
  // so a revert built from only the inline declared rules would DELETE them (silent data loss
  // — a self-ref / peer / prefix-list rule wiped). Merge them back into the revert value so
  // CC preserves them. Same shape classify uses to subtract them (buildSiblingSgRules).
  siblingSgRules?: Record<string, { ingress: unknown[]; egress: unknown[] }>;
  // logicalId -> the RAW live model (read.live, pre-normalize). Used to sanitize a bare
  // `null` array-element husk out of a Cloud Control revert patch (#641 symptom 2): the husk
  // is stripped from the DIFF view (cc-api-strip) but persists in Cloud Control's OWN
  // server-side model, so a CC UpdateResource of ANY property on the same resource fails
  // model validation ("expected type JSONObject, found Null") unless the patch also drops it.
  liveByLogical?: Map<string, Record<string, unknown>>;
  // The stack's deploy identity, so a REVERT_SET_DEFAULT_PATHS entry whose default lives in
  // CONTEXT_ARN_DEFAULTS (a {partition}/{region}/{accountId}-templated value, e.g. GuardDuty
  // entity-set ExpectedBucketOwner, #1694) can resolve the placeholder at plan time. Absent
  // (unit calls without it) the resolution is skipped and the op falls back to the bare
  // `remove` — fail-safe, same as before.
  identity?: { accountId?: string; region?: string };
  // logicalId -> the resource's declared (desired) model — the gather model, which keeps
  // write-only values. Needed by the #1709 derived-default revert route (the derivations
  // are functions of the declared inputs: Route53 HealthCheckConfig.Type, TargetGroup
  // Protocol/TargetType, the write-only replica marker SourceDBInstanceIdentifier) and by
  // the #1710 companion-removes guard (never strip a sibling the template declares).
  // Absent (unit calls without it): derived paths fall back to the static routes exactly
  // as before — fail-safe.
  declaredForLogical?: (logicalId: string) => Record<string, unknown> | undefined;
  // #2005: the FULL reconciled finding set (baseline + ignores applied, BEFORE any
  // per-finding selection). An atomic group's membership is judged on it, so a selection
  // covering only part of a group refuses at plan time. Absent = `findings` itself.
  fullFindings?: readonly Finding[];
}

// True when a finding path is AT or UNDER any create-only schema path. The schema's
// `createOnlyPaths` are full dotted paths with `*` wildcards (e.g. `EncryptionConfiguration
// .KmsKey`, `PosixUser.*`, `Foo.*.Bar`); a finding's array-index segments (`[id]` or a
// numeric `.0`) align with those `*`. Segment-wise PREFIX membership, so a NESTED
// create-only property (parent mutable) is caught — the previous top-level-only check
// (`createOnly.has(firstSegment)`) missed those, and a `revert` then built an in-place
// patch that AWS rejects only at apply time (e.g. ECR `EncryptionConfiguration.KmsKey`,
// EFS AccessPoint `PosixUser.*`).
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
    // Block when EITHER path is a prefix of the other (segment-wise; a `*` on either
    // side is a wildcard):
    //  - create-only path ⊆ finding path: the finding IS, or is nested under, a
    //    create-only property — an in-place patch on it is rejected (the nested
    //    create-only fix);
    //  - finding path ⊆ create-only path: the finding is a PARENT of a create-only
    //    property. drift-calculator emits a finding at the PARENT path for a
    //    length-/shape-changed array or object, so reverting it rewrites the whole
    //    subtree — INCLUDING the create-only descendant — which AWS also rejects as a
    //    replacement. Without this the revert proceeded and failed only at apply time
    //    (e.g. a length change in an object array whose elements carry a create-only
    //    sub-field, like EFS AccessPoint PosixUser under a replaced parent).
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

// #1405: resource types whose out-of-band `added` finding CANNOT be reverted by a Cloud
// Control DeleteResource — the CC registry has NO delete handler for the type, so a
// `delete`-kind item would be built and then FAIL only at apply with
// `UnsupportedActionException: Resource type <T> does not support DELETE action`. Pre-classify
// them as `notRevertable` up front — the honest twin of the `deleted` / `no physical id`
// gates — instead of offering a delete that loudly fails. Detection + record / ignore still
// work. A type with a type-specific SDK deleter (`SDK_DELETERS`) is EXEMPT from this bar (the
// gate below checks `!SDK_DELETERS[type]`): the `delete`-kind item is built and routed through
// that deleter at apply, not CC — so it IS revertable and must NOT be pre-classified notRevertable.
//   - AWS::EC2::NetworkAclEntry: live-proven (#1315/#1405). CC GetResource reads it via the
//     SDK override (`readEc2NetworkAclEntry`), but DeleteResource returns the unsupported-action
//     error above (its CFn delete flows through the parent NetworkAcl's EC2 API, not CC). No SDK
//     deleter yet → still barred.
//   - AWS::Route53::RecordSet: NON_PROVISIONABLE per describe-type — a CC DeleteResource returns
//     UnsupportedActionException (#1312). Surfaced by the HostedZone child enumerator; its real
//     delete goes through the Route53 `ChangeResourceRecordSets` API (a DELETE change), now wired
//     as the `deleteRoute53RecordSet` SDK deleter (#1431) → EXEMPT (revertable via SDK).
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
  // Where the declared template carries GetTemplate-masked non-ASCII text: the demoted
  // readGaps in this plan's own input plus the caller-supplied full-set keys (the
  // interactive flow narrows the input to picked findings, which exclude readGaps).
  const maskGapKeys = maskReadGapKeysOf(findings);
  for (const k of opts.maskReadGapKeys ?? []) maskGapKeys.add(k);
  // Collapse the per-element findings of an UNORDERED_OBJECT_ARRAY into ONE whole-array
  // replacement (see Finding.wholeArrayRevert): classify sorted both sides before the diff,
  // so each finding's array index is a SORTED position that does NOT map to the live raw
  // index — a Cloud Control sub-path patch would corrupt the wrong live element. Reverting
  // the WHOLE declared array converges deterministically regardless of live order. Track the
  // (logicalId, arrayPath) pairs already emitted so N element findings yield ONE op.
  const wholeArrayEmitted = new Set<string>();
  // #2005: an atomic group (SDK_GROUP_WRITERS) is decided on the FULL finding set — before
  // any per-finding selection — so neither a skipped nor a refused member can come back as an
  // implied write or leak to Cloud Control. A resource whose full set has a finding at the
  // spec's trigger path is group-bound: EVERY finding at a group path then reverts only in the
  // group item. If any member is ignored, unrecorded without --remove-unrecorded, or not
  // selected while another member is, the WHOLE group is refused with ONE entry.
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
      groupMembers.delete(t.logicalId); // not part of this plan at all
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
    // Show the construct path WITHIN the stack (stack/Stage prefix stripped), the same as the
    // check report — the revert banner already names the stack. Full path when unstripped.
    const displayId = f.constructPath
      ? withinStackPath(f.constructPath, opts.stackName ?? '')
      : f.logicalId;
    // #2005: a member of a group-bound resource whose group is refused or unselected is
    // written nowhere (the group's one entry, if any, was pushed above).
    if (
      SDK_GROUP_WRITERS[f.resourceType]?.paths.has(f.path) &&
      groupBound.has(f.logicalId) &&
      !groupMembers.has(f.logicalId)
    )
      continue;
    // Rewrite a per-element unordered-object-array finding to its whole-array path+value, and
    // drop the duplicates (one op per array). A finding whose path is ALREADY the whole array
    // (a length-mismatch drift, e.g. an SG whose live rules reflect sibling resources) is left
    // untouched — its revert is already a whole-array replace.
    if (f.tier === 'declared' && f.wholeArrayRevert && f.path !== f.wholeArrayRevert.path) {
      const waKey = `${f.logicalId}\0${f.wholeArrayRevert.path}`;
      if (wholeArrayEmitted.has(waKey)) continue;
      wholeArrayEmitted.add(waKey);
      f = { ...f, path: f.wholeArrayRevert.path, desired: f.wholeArrayRevert.value };
    }
    // #688: a property the stack delegates to Application Auto Scaling (a sibling ScalableTarget
    // governs it). classify folded the in-band case; this residual finding is an out-of-band value
    // BEYOND the declared band. Writing the declared initial value back would be re-adjusted by the
    // scaler on its next evaluation — a non-convergent revert (the #667 flavor), so refuse it.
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
    // #1730: the listener rule's forward action is governed by an ECS blue/green deployment.
    // classify folded the within-pair case; this residual finding is a retarget OUTSIDE the
    // declared production/alternate pair. Writing the declared action back would be re-written
    // by the deployment controller on its next deployment — non-convergent, so refuse it.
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
      // a resource deleted out of band cannot be patched back — it must be
      // recreated by re-deploying the stack.
      notRevertable.push({
        displayId,
        resourceType: f.resourceType,
        path: f.path,
        reason: 'deleted — recreate via cdk deploy',
      });
      continue;
    }
    if (f.tier === 'added') {
      // PR4: an UNRECORDED added resource (no baseline entry — the user has not decided
      // on it) is excluded from the default plan, exactly like an unrecorded undeclared
      // value: a default revert would DELETE it (the destructive mirror of the
      // subtractive model). Refuse unless --remove-unrecorded; the fork is the same —
      // record it if the live resource should stay, --remove-unrecorded to delete it.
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
      // #764: a RECORDED (endorsed) `added` resource that later CHANGED stays tier
      // `added` with `unrecorded` UNSET — applyBaseline keeps it with the recorded baseline
      // model on `desired` + a "changed since record" note (the ONLY way an added finding
      // carries a `desired`). Reverting it still has only ONE lever — DeleteResource of the
      // WHOLE resource — so `revert --yes` would DELETE an endorsed out-of-band
      // DBInstance/ECS Service with no delete-specific gate (the interactive multiselect's
      // unselected-by-default `(DELETE)` rows are the real gate, skipped under --yes). That
      // is the destructive mirror of the undeclared asymmetry: a recorded VALUE that
      // changed is RESTORED to the baseline, but a recorded RESOURCE that changed was being
      // DELETED. Extend the same `--remove-unrecorded` opt-in the unrecorded branch above
      // uses: a recorded-added delete is a DESTRUCTIVE op, so it must not be auto-applied
      // under --yes without the explicit opt-in. (A recorded-added that did NOT change is
      // suppressed in applyBaseline and never reaches here.)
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
      // an out-of-band resource (not in the template) is reverted by DELETING it via
      // Cloud Control DeleteResource. f.physicalId is the CC identifier (the composite
      // `RestApiId|ResourceId[|HttpMethod]`). Modeled as a `delete`-kind item carrying a
      // single pseudo-op so the picker / count / filter machinery (which is op-based)
      // works unchanged; the apply path branches on kind and never serializes the op.
      if (!f.physicalId) {
        notRevertable.push({
          displayId,
          resourceType: f.resourceType,
          path: f.path,
          reason: 'no physical id',
        });
        continue;
      }
      // #1405: Cloud Control has no DeleteResource handler for this type — a `delete` item
      // would fail only at apply (UnsupportedActionException). Report it honestly up front,
      // UNLESS a type-specific SDK deleter exists (#1431 Route53 RecordSet): then the delete
      // routes through that deleter at apply and IS revertable, so fall through to build it.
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
    // A nested undeclared value whose path addresses an ARRAY ELEMENT (`Prop[<id>].sub`)
    // is detect/record-only, NOT revertable: `toPointer` builds a flat RFC6902 pointer by
    // splitting on '.', so the bracket survives as a literal segment (`/Prop[<id>]/sub`)
    // that targets a key named `Prop[<id>]`, not the array element — a malformed patch (the
    // same reason R78 abandoned index-based array patches). A PURE-DOTTED nested path
    // (`Environment.Variables.<key>` free-form map keys, or a sub-field of a declared
    // object) IS a valid pointer that Cloud Control applies read-modify-write (proven live
    // removing an out-of-band Lambda env var), so it falls through to the normal revert
    // below. Detect by PATH SHAPE, not Finding.nested: a baseline value REMOVED since
    // record is reconstructed (baseline-file.ts) WITHOUT the flag, but keeps its nested
    // path. A top-level undeclared path is a single key (never contains '.'/'['), and
    // declared drift is a different tier — so this never blocks a top-level revert.
    // #1745: an ELB attribute-bag element escapes the array-element bar when the per-key
    // prop writer exists AND a revert value resolves (the baseline-recorded value, or the
    // curated per-key default) — the bar's rationale (no flat pointer) does not apply to
    // an attributeKey-routed SDK write. No writer / no value → stays barred (honest).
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
    if (!DRIFT_TIERS.has(f.tier)) continue; // only declared/undeclared are drift to revert
    // A declared desired that carries GetTemplate `?`-masked non-ASCII text (judged
    // against the intact live value) must NOT be written back: the write would stamp
    // literal `?` runs over the live text wherever the template's non-ASCII literals
    // were masked. Only the declared tier is at risk — undeclared reverts write baseline
    // values recorded from the intact LIVE read. Two detections (see
    // hasGetTemplateMaskedLeaf / maskReadGapKeysOf):
    //   1. the finding's own desired/actual pair walks to a masked leaf, or
    //   2. WHOLE-ARRAY reverts only: a sibling GetTemplate-masked readGap sits under the
    //      same array path — the whole declared array being written contains that masked
    //      element even though this finding's own pair (whole array vs one edited leaf)
    //      cannot align to reveal it. Gated on wholeArrayRevert so a per-key writer that
    //      sends ONLY the edited attribute (ELB bags) is never false-blocked by a masked
    //      SIBLING it does not write.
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
    // A SYNTHETIC integrity signal an SDK_SUPPLEMENTS reader computes (ELBv2 TrustStore
    // `CaCertificatesBundleSha256`, a digest of the live CA bundle content — #505) is not a
    // real AWS property, so it has no write target: a `remove` would fail. It exists only to
    // re-surface an out-of-band content swap as recordable undeclared drift; report it
    // detect/record-only.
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
    // CC-gap types are revertable only when we have a type-specific SDK writer — UNLESS
    // the override is a mere READ workaround on a CC-mutable type (see the set above),
    // in which case a CC UpdateResource revert is valid and we fall through to it.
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
    // UNRECORDED values (R62): the user never decided on them, so a default plan
    // would otherwise REMOVE every such value (the subtractive model's failure
    // mode is "check is noisy", but the revert mirror of that is destructive).
    // Refuse unless --remove-unrecorded. Evaluated BEFORE the create-only guard
    // (R35): the fundamental blocker is "no revert target exists".
    // The reason wording is a FORK, not a sequence (R55): "record first, then
    // revert" reads as if record were a step toward reverting THESE values, but
    // recording them endorses them (they leave the report entirely) — record is
    // for values that are RIGHT; --remove-unrecorded is for values that are WRONG.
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
    // create-only property: an in-place UpdateResource patch would be rejected (the
    // change needs a replacement) — report it now instead of failing at apply time.
    // EXEMPT a type whose SDK writer REBUILDS the resource (#1714,
    // SDK_REBUILD_WRITER_TYPES): a remove+re-create writer applies create-only changes
    // by construction (Lambda::Permission — EVERY property is createOnly in the
    // registry schema, the resource is CFn-immutable, yet RemovePermission +
    // AddPermission converges the same statement identity in place).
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
    // AWS::SSM::Parameter Tier: AWS forbids an advanced->standard downgrade via
    // PutParameter ("You can't downgrade a parameter from the advanced-parameter tier
    // to the standard-parameter tier" — live-proven), so reverting an out-of-band Tier
    // UPGRADE (the common case) would always fail at apply. Report it not-revertable
    // instead. The reverse (declared Advanced, restore an upgrade) is allowed and stays
    // revertable. Detection still works.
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
    // R111: an IAM Role whose sibling AWS::IAM::Policy names could NOT be resolved
    // statically keeps the sibling-managed (DefaultPolicy) entries in its live
    // Policies array — classify could not separate them, and marked this finding
    // accordingly. The per-entry writer (writeIamRoleInlinePolicies) deletes every
    // prior entry the declared set drops, so reverting here would DELETE a managed
    // inline policy, removing real IAM grants. Refuse rather than wrong-write.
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
    // property-scoped SDK writers match the EXACT top-level finding path only
    // (deeper paths keep going through Cloud Control); a resource can therefore
    // split into one cc item and one sdk item per scoped path — key the grouping
    // by kind (+ path when prop-scoped) so each item resolves to ONE writer.
    const propScoped =
      !SDK_WRITERS[f.resourceType] &&
      SDK_PROP_WRITERS[f.resourceType]?.[bagElement?.prop ?? f.path] !== undefined;
    // #2005: a group-scoped SDK writer batches every finding at its paths into ONE sdk item,
    // but only when the trigger finding is in the plan (else they stay on Cloud Control).
    const groupSpec = SDK_GROUP_WRITERS[f.resourceType];
    const inGroup = !SDK_WRITERS[f.resourceType] && !propScoped && !!groupSpec?.paths.has(f.path);
    const groupScoped = inGroup && groupMembers.has(f.logicalId);
    // A nested-path SDK writer (SDK_NESTED_WRITERS) reverts a DEEP sub-field its predicate
    // matches (e.g. ApiGateway Method integration knobs). Unlike propScoped, every matching
    // nested op of one resource batches into ONE sdk item (no path suffix in the key below) —
    // the writer translates them to the type's native granular API in one or few calls.
    const nestedScoped =
      !SDK_WRITERS[f.resourceType] && !propScoped && !groupScoped && isNestedSdkWritable(f);
    // A JSON-string property (JSON_STRING_PROPS) can NEVER be reverted via Cloud Control:
    // CC re-serializes the JSON it stores into the provider's string field with spaces,
    // which the provider rejects (Config: "Blank spaces are not acceptable") — proven live.
    // So it MUST route to an SDK writer that writes the compact JSON string directly; if no
    // writer covers it, refuse rather than emit a CC patch that always fails at apply.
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
    // A writeOnly property an SDK_SUPPLEMENTS reader makes COMPARABLE (so drift on it is
    // detected) but that Cloud Control still cannot sub-path patch: CC cannot navigate
    // INTO a writeOnly prop it can't read, so an `add` at a nested path (e.g. ECS
    // ServiceConnectConfiguration.Services.0.ClientAliases.0.DnsName) is rejected ("can
    // only be updated using 'add' operation") — only re-supplying the WHOLE top-level
    // prop works, which needs the full declared value threaded to a type-specific SDK
    // writer. Until that writer exists, report it not-revertable rather than emit a CC
    // patch that always fails at apply. Detection still works.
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
    // A resource type that can never be patched via Cloud Control UpdateResource — the apply
    // fails with a raw UnsupportedActionException — must bar the doomed cc-kind revert here
    // with a clear reason instead of emitting a patch that always fails. Two cases:
    //   (a) #908: the schema declares a `handlers` block but NO `update` handler (create/read/
    //       delete only — e.g. AWS::CloudFront::MonitoringSubscription) → `updatable === false`.
    //   (b) #1091: a CFn-legacy type read via SDK_OVERRIDES whose registry schema has NO
    //       `handlers` block AT ALL (ACM Certificate's shape) → `hasHandlers === false`. Here
    //       `updatable` is `undefined`, but that undefined means "handlers legitimately absent",
    //       NOT "schema unavailable" — so the #858 undefined-degrade skip (which leaves a
    //       genuinely schema-unavailable type UNBARRED, `hasHandlers` undefined) must not swallow
    //       it. The SDK_OVERRIDES guard confines this to types we KNOW are read via an SDK
    //       override (a pure CC-read type has a handlers block by construction). NOTE: most such
    //       types (ACM included) are ALSO caught by the broader SDK_OVERRIDES-not-in-
    //       CC_REVERTABLE_DESPITE_READ_OVERRIDE bar earlier in this loop; this is the narrower
    //       safety net for a handler-less type that IS on that allowlist (so it falls through the
    //       broader bar) yet can never take a CC UpdateResource.
    // EXEMPT (both cases): a type with a type-specific SDK writer (SDK_WRITERS / prop- / nested-
    // scoped) reverts via its own API, and a `delete`-kind out-of-band-added item already
    // `continue`d far above.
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
    // A type whose Cloud Control UpdateResource rejects ANY patch (CC_UPDATE_REJECTED_TYPES —
    // e.g. KinesisVideo Stream / SignalingChannel, whose Tags schema has minItems:1 so a CC PUT
    // never validates) but that DOES have an update handler (so the #908/#1091 bar above did not
    // fire): a cc-kind revert of a path NOT covered by a type-specific SDK writer would emit a
    // patch that always fails at apply with a raw error. Bar it up front, EXEMPT for a
    // writer-covered path (SDK_WRITERS / prop- / nested-scoped) exactly like the bars above. (#1313)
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

    // Reverting an SG's reflected SecurityGroupIngress/Egress is a whole-array CC replacement;
    // merge back the rules declared by sibling standalone SG-rule resources (which the live SG
    // reflects but the inline declared value omits) so the replacement does not DELETE them.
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
    // (#1745: a bag element groups under its BAG prop so declared per-key drift and
    // undeclared bag elements of one resource land in the same writer item)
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
    // #1710: a default write rejected while an incompatible sibling echo remains in the
    // model (TargetGroup HC back to TCP with L7 Matcher/HealthCheckPath present; Volume
    // back to gp2 with the gp3 Iops/Throughput echoes) must carry the sibling removes in
    // the SAME patch — live-proven convergent. Only cc-kind patches (SDK writers build
    // native payloads); gated on the sibling being present in the raw live model (a
    // remove of an absent path fails the whole patch) and NOT declared (declared intent
    // is never stripped — its own declared-tier op governs it).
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
          // #967 contract semantics: plumbing that exists only to make the CC patch valid —
          // never a standalone selectable row, and the convergence no-op detector skips it
          // (an ECS-managed DesiredCount echo persists by design after the DAEMON
          // DeploymentConfiguration revert, #1740 — flagging it was a false NOT-reverted).
          contract: true,
          human: `${sibling} -> remove (incompatible with the restored default)`,
        });
      }
    }
    itemsByLogical.set(key, item);
  }

  // #2005: a group-scoped sdk item is ONE atomic transition. Its spec decides, from the
  // declared model and the raw live model, either to refuse it (ONE not-revertable entry per
  // resource, carrying the manual command) or to append the implied writes the native call
  // makes (listed in the plan, never separately selectable) and pin the item's full op set.
  for (const [key, item] of [...itemsByLogical]) {
    if (!key.endsWith(' group')) continue;
    const spec = SDK_GROUP_WRITERS[item.resourceType];
    if (!spec) continue;
    // Every member must have reached the item: a member some other bar refused would
    // otherwise be re-planned as an implied write. Refuse the whole group instead, folding
    // the members' own entries into one.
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

  // #641 symptom 2: a Cloud Control UpdateResource patch is applied by CC to its OWN
  // server-side model, which still carries any bare-null array husk the service echoes on
  // read (e.g. S3 `TagFilters: [null]`). Prepend `remove` ops that strip the husk so the
  // resulting model validates — otherwise the revert of an UNRELATED property on that
  // resource hard-fails with a model-validation error. Only `cc` items (SDK writers build
  // their own native payloads, never a CC patch); computed once per resource from its raw
  // live model.
  if (opts.liveByLogical) {
    for (const item of itemsByLogical.values()) {
      if (item.kind !== 'cc') continue;
      const live = opts.liveByLogical.get(item.logicalId);
      if (!live) continue;
      // #853: carry the raw live model onto the item so toPatchDocument can source an
      // index-bearing `test` op's value from the RAW domain (not canonicalized `op.prior`).
      item.liveRaw = live;
      const huskOps = nullHuskRemovalOps(live);
      if (huskOps.length > 0) item.ops.unshift(...huskOps);
      // #1752: GuardDuty Detector patches need the DataSources→Features translation +
      // the two exclusivity companion removes or the handler rejects the whole patch.
      if (item.resourceType === 'AWS::GuardDuty::Detector') {
        applyGuardDutyDetectorPatchShape(item, live);
      }
    }
  }

  // Order DELETE items LAST. A `delete` (out-of-band `added` resource) can be REFERENCED
  // by an undeclared property on another resource in the SAME plan — e.g. an ApiGateway
  // Method's undeclared `RequestValidatorId` points at the out-of-band RequestValidator the
  // plan also deletes. The provider rejects deleting a still-referenced resource, so the
  // dereference (property remove/revert via cc/sdk) MUST run before the delete. Apply order
  // == plan order (stack-actions iterates plan.items), so fix it here once: a STABLE
  // partition keeps every property write ahead of every delete while preserving the
  // relative order within each group (so the picker / dry-run preview match apply order).
  const ordered = [...itemsByLogical.values()];
  const items = [
    ...ordered.filter((i) => i.kind !== 'delete'),
    ...ordered.filter((i) => i.kind === 'delete'),
  ];
  return { items, notRevertable };
}

// Raw CFn / SAM templates legally declare integers/booleans as STRINGS
// (`"DelaySeconds": "300"`, `"Enabled": "true"` — CloudFormation coerces them to the
// resource's real type at deploy). Detection folds `"300"` vs `100` fine (the global
// stringly-equal guard), but a genuine drift's revert patch would write the STRING
// `"300"` into an integer-typed Cloud Control model property, which CC rejects with
// `ValidationException: expected type: Integer, found: String` — the drift is then
// permanently unrevertable for raw-CFn/SAM users (#725).
//
// The target property's real JSON type is exactly the type CloudFormation already
// coerced the live value to, so `live` (the finding's `actual`) IS the type oracle:
// coerce a string `desired` toward `live`'s type when `live` is a number or boolean.
// Only a CLEAN, LOSSLESS representation coerces (a finite numeric string for a number;
// `"true"`/`"false"` for a boolean) — anything else (`"abc"` for an integer, an empty
// string, whitespace) is left VERBATIM so a malformed declaration is never corrupted
// (fail safe = today's behavior). A `desired` that is genuinely a string coerces
// nothing, because when the property's real type is string the LIVE value is a string
// too, so neither branch below fires. This changes ONLY the value written on the revert
// path; detection/fold are untouched.
function coerceDeclaredScalar(desired: unknown, live: unknown): unknown {
  if (typeof desired !== 'string') return desired;
  if (typeof live === 'number') {
    // Number('') / Number('  ') are 0 (a silent, lossy coercion), so require the string
    // to actually contain a digit before trusting Number().
    const n = Number(desired);
    if (Number.isFinite(n) && desired.trim() !== '') return n;
    return desired;
  }
  if (typeof live === 'boolean') {
    if (desired === 'true') return true;
    if (desired === 'false') return false;
    return desired;
  }
  // bigint live is out of scope (CC models use JSON number/integer); string/object/etc.
  // targets are left verbatim.
  return desired;
}

// Resolve a CONTEXT_ARN_DEFAULTS template for the set-default revert path: the same
// {partition}/{region}/{accountId} substitution classify uses for the fold side (#1694).
// Undefined when the type/path has no template or the identity is unresolved — the caller
// then falls through to the bare `remove` (fail-safe).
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

// #1709: DERIVED defaults (fold tier 2 — classify computes them into its LOCAL
// knownDef/knownDefPaths, never into the exported static tables) need the SAME value on
// the revert side, or the revert either bare-`remove`s (live-proven silent no-op on
// Route53 HealthCheck Port and the ELBv2 TargetGroup health-check pair) or — worse —
// writes the STATIC table value that the derivation overrides (the RDS replica
// BackupRetentionPeriod 1-vs-0 wrong-value revert). Derive through the shared
// normalize/derived-defaults.js helpers so classify and revert can never disagree.
// `declared` is the gather desired model, which keeps write-only values (the replica
// marker SourceDBInstanceIdentifier is write-only). Returns undefined for a path/type
// with no derivation — callers fall through to the static routes.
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
  // #2005: an express-configuration cluster's networking flags derive from
  // WithExpressConfiguration (write-only, kept in the gather desired model) — the same
  // derivation classify folds with.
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
  // #1740: a DAEMON-scheduled ECS service's rollout band derives 100/0 (the static
  // KNOWN_DEFAULT_PATHS entries carry the REPLICA 200/100 — sourcing them here would
  // wrong-write a DAEMON service's band). The whole-object arm exists because the bare
  // `remove` is live-impossible (the CC model's DesiredCount echo fails DAEMON
  // validation) — see ecsDaemonDerivedDeploymentConfiguration + the companion remove.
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
  // Unreachable in practice (PutRetentionPolicy rejects DELIVERY groups, so the value
  // cannot drift out of band) — kept for the classify/revert single-source invariant.
  if (resourceType === 'AWS::Logs::LogGroup' && path === 'RetentionInDays') {
    return logsDeliveryDerivedRetention(declared['LogGroupClass']);
  }
  return undefined;
}

// #1710: some explicit default writes are REJECTED while an incompatible sibling echo
// remains in Cloud Control's read-modify-write model — the revert patch must carry the
// sibling removes too. Keyed `${resourceType}\0${path}`; the resolver receives the value
// being written and returns the TOP-LEVEL sibling keys to drop. Both entries live-proven
// by stackless CC probes (2026-08-02): the add alone was rejected, the combined patch
// converged. Applied only when the sibling is present in the raw live model and not
// declared in the template (a declared sibling is the user's intent — never strip it).
export const REVERT_COMPANION_REMOVES: Record<string, (value: unknown) => readonly string[]> = {
  // Reverting the HC protocol back to TCP (GENEVE / NLB-family derived default) while the
  // out-of-band L7 config remains fails with "Health check matchers are not supported for
  // TCP health checks" — drop the HTTP-only Matcher/HealthCheckPath echoes.
  'AWS::ElasticLoadBalancingV2::TargetGroup\0HealthCheckProtocol': (value) =>
    value === 'TCP' ? ['Matcher', 'HealthCheckPath'] : [],
  // Reverting VolumeType to a type that forbids the provisioning parameters fails with
  // "The parameter iops is not supported for gp2 volumes" — drop the gp3/io* echoes (the
  // service re-materializes the target type's own defaults: gp2 re-read Iops 100).
  'AWS::EC2::Volume\0VolumeType': (value) =>
    value === 'gp2' || value === 'standard' || value === 'st1' || value === 'sc1'
      ? ['Iops', 'Throughput']
      : value === 'io1' || value === 'io2'
        ? ['Throughput']
        : [],
  // #1740: reverting a DAEMON service's DeploymentConfiguration while the CC model still
  // carries the ECS-managed DesiredCount echo fails with "The daemon scheduling strategy
  // does not support a desired count for services" (live, variants6-hunt 2026-08-10) —
  // drop the echo from the same patch. The live-presence + not-declared gates keep a
  // REPLICA service's DECLARED DesiredCount untouched, and an undeclared one is
  // no-change-on-absence for the ECS provider.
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
      // Coerce a string-typed declared scalar toward the live value's real JSON type
      // (#725) — see coerceDeclaredScalar. A non-scalar `desired` (whole object/array
      // drift) passes straight through: coerceDeclaredScalar only touches a string.
      value: coerceDeclaredScalar(f.desired, f.actual),
      // Carry the current live value as `prior`, exactly like the undeclared branches
      // below. A property-scoped SDK writer that reverts PER ENTRY needs it:
      // `writeIamRoleInlinePolicies` deletes every inline policy present in `prior`
      // that the declared `value` no longer keeps. Without `prior` a declared
      // `/Policies` drift (a rogue inline policy added out of band → whole-array drift)
      // would re-PUT the declared policies but NEVER delete the rogue one — a silent,
      // security-relevant incomplete revert. Cloud Control serialization ignores
      // `prior`, and the ELB attribute-bag writers key off `attributeKey`, so this is
      // inert for them.
      prior: f.actual,
      ...(f.attributeKey !== undefined && { attributeKey: f.attributeKey }),
      human: `${f.path}${f.attributeKey ? `[${f.attributeKey}]` : ''} -> deployed-template value`,
    };
  }
  // undeclared: recorded before? restore that value; else it is a new addition -> remove.
  // `prior` carries the finding's current live value for property-scoped SDK
  // writers (per-entry revert); Cloud Control serialization ignores it.
  const wasRecorded = recorded.find((a) => a.logicalId === f.logicalId && a.path === f.path);
  // #1745: an ELB attribute-bag element reverts via the per-key prop writer (R78
  // attributeKey ops), never a CC pointer — the bracket path is flat-unpatchable, but
  // the write mechanism and value source both exist. Value preference: the baseline
  // value when the finding carries/records one (restore), else the curated per-key
  // default (shared elbAttributeDefaultsFor, so classify and revert can never
  // disagree). The plan-loop bar already refused the no-writer / no-value cases.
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
    // removed-undeclared finding: re-add the baseline value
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
  // #1709: a DERIVED default (computed from the declared inputs — never in the static
  // tables) writes its derived value explicitly, BEFORE the static routes: it must both
  // rescue the paths the static tables miss (Route53 HealthCheckConfig.Port, the ELBv2
  // TargetGroup health-check pair — bare `remove` was a live-proven silent no-op) and
  // OVERRIDE a static value the derivation shadows (an RDS replica's
  // BackupRetentionPeriod derives 0; the static KNOWN_DEFAULTS 1 sourced below would
  // silently turn replica backups ON).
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
  // A property the provider won't reset on absence (REVERT_SET_DEFAULT_PATHS): write the
  // known AWS default explicitly instead of a no-op `remove` (e.g. IAM Role
  // MaxSessionDuration). The value is the same KNOWN_DEFAULTS default that mutes an
  // at-default first sighting; if it is somehow absent we fall through to `remove`.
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
  // A NESTED value AWS materializes as a default (KNOWN_DEFAULT_PATHS, descended via
  // NESTED_ARRAY_IDENTITY): SET that default rather than `remove` it. Some providers keep
  // the existing value when a field is merely absent from the patch, so a bare `remove` is a
  // silent no-op (Route53Resolver FirewallDomainRedirectionAction — proven live). The
  // schemaPath normalizes the identity bracket to the `.*` the table is keyed by.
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

// Cloud Control applies an UpdateResource patch read-modify-write: it reads the
// current model, applies the patch, and hands the result to the provider's update
// handler. Read handlers CANNOT return write-only properties, so any write-only
// property absent from the patch vanishes from the desired state on every CC-routed
// update (cdkd #812). For most types the loss is silent; some hard-fail — e.g.
// reverting any property on an AWS::ECS::Service with a managed EBS volume drops the
// write-only `VolumeConfigurations` and UpdateService rejects with "Task definition
// has configuredAtLaunch volume but no volume configuration provided at runtime".
//
// Re-include every TOP-LEVEL write-only property present (and fully resolved) in the
// declared model that the patch does not already touch — restoring the CC
// read-modify-write contract. Only `cc`-kind items need this (SDK writers don't
// read-modify-write through Cloud Control). An UNRESOLVED declared value is skipped
// (we cannot send a sentinel); the patch then omits it exactly as before, so this
// never makes a borderline revert WORSE than today.
// Navigate a dotted path (e.g. `LoginProfile.Password`) in a declared model; returns
// undefined if any segment is missing or non-object. Used to re-include a NESTED
// write-only value from the template's intent.
function valueAtDottedPath(model: Record<string, unknown>, path: string): unknown {
  let node: unknown = model;
  for (const seg of path.split('.')) {
    if (node === null || typeof node !== 'object' || Array.isArray(node)) return undefined;
    node = (node as Record<string, unknown>)[seg];
  }
  return node;
}

export function writeOnlyReincludeOps(
  declared: Record<string, unknown> | undefined,
  schema: SchemaInfo | undefined,
  existingOps: PatchOp[],
  resourceType?: string,
  // The raw live model (CC read + SDK supplement). The SOLE value source for an
  // override-readable prop (WRITEONLY_REINCLUDE_OVERRIDE_READABLE); unused otherwise.
  live?: Record<string, unknown>,
  // Override-readable paths a selected sdk item of the same resource is reverting
  // (sdkRevertedOverrideReadablePaths): for these the value source is DECLARED, not live.
  declaredSourced?: ReadonlySet<string>
): PatchOp[] {
  if (!declared || !schema) return [];
  // The override-readable write-only props the exemption stripped (#1941) are appended so
  // the loop below re-includes them under exactly the same skip rules, valued from LIVE.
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
  // Iterate the FULL write-only paths, not just the top-level set: a NESTED write-only
  // property (AWS::IAM::User LoginProfile.Password, AWS::Amplify::App
  // BasicAuthConfig.Password) is never a top-level key, so the old top-level-only loop
  // re-included nothing — and a cc revert touching another property sent the parent
  // object (e.g. LoginProfile, which CC returns WITHOUT the write-only Password) to
  // UpdateResource, which RESET the credential. Re-include each resolved write-only value
  // present in the declared model from its template intent — except an override-readable
  // prop (WRITEONLY_REINCLUDE_OVERRIDE_READABLE), which re-includes its LIVE value unless a
  // selected sdk item reverts it (#1941).
  for (const path of writeOnlyPaths) {
    if (path.includes('*')) continue; // a wildcard (array-element) write-only — no single value to re-include
    // A side-effectful write-only prefix (WRITEONLY_REINCLUDE_SKIP above): re-including
    // it would WRITE (redeploy code), not merely preserve — skip unless the patch itself
    // targets it (in which case the op is already in existingOps, not re-included here).
    if (skipPrefixes.some((p) => path === p || path.startsWith(`${p}.`))) continue;
    // A property that is write-only AND create-only must NEVER enter an update patch:
    // Cloud Control hard-rejects any op on a create-only path ("createOnlyProperties
    // [...] cannot be updated"), failing the WHOLE revert at apply time — even though
    // the op only re-includes the property to satisfy the read-modify-write contract.
    // Omitting it is also safe: a create-only property is fixed at creation, so the
    // provider's update handler preserves it regardless of whether the patch carries it
    // (unlike a mutable write-only prop, it cannot silently vanish). Live-proven by an
    // AWS::ElastiCache::ReplicationGroup revert: CacheSubnetGroupName is both write-only
    // and create-only, so re-including it made every revert fail "createOnlyProperties
    // [/properties/CacheSubnetGroupName] cannot be updated".
    if (isUnderCreateOnly(path, schema.createOnlyPaths)) continue;
    // A write-only prop that is ALSO conditional-create-only (RDS DBInstance
    // DBSnapshotIdentifier / SourceDBInstanceIdentifier — create-only ONLY when restoring
    // from a snapshot / creating a read replica) must ALSO be skipped. parseSchema keeps
    // conditionalCreateOnlyProperties OUT of createOnlyPaths (so the revert BAR does not
    // block reverting everyday mutable props — #413/#421), so the isUnderCreateOnly check
    // above does NOT catch these. But re-including such a prop into a CC read-modify-write
    // patch is fatal: a read handler never returns a write-only prop, so the update handler
    // sees the re-included value as NEWLY ADDED, and for a prop that is create-only in its
    // condition the "added" transition IS the create-only condition → the WHOLE revert fails
    // (#1330, the #252 failure class — e.g. reverting BackupRetentionPeriod on a
    // snapshot-restored DBInstance failed because `add /DBSnapshotIdentifier` was re-included).
    // Omitting it is safe by the SAME argument as the createOnly skip: the prop is fixed at
    // creation in its create-only condition, and the provider preserves an absent write-only
    // prop it cannot diff. The revert BAR (#413's honest-failure contract) is UNTOUCHED — only
    // this re-inclusion path changes.
    if (isUnderCreateOnly(path, schema.conditionalCreateOnlyPaths ?? [])) continue;
    // An override-readable prop is preserved from LIVE (no live value → skipped, never a
    // declared fallback — see WRITEONLY_REINCLUDE_OVERRIDE_READABLE). It still requires a
    // declared value: an undeclared one has no template intent to keep alive.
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

// Cloud Control applies a `/Tags` patch read-modify-write: it reads the live model
// (which AWS augments with `aws:cloudformation:*` / `aws:*` managed tags), applies the
// patch, then hands the result to the provider's update handler. The handler diffs the
// resulting tag set against the live set and UNtags whatever is gone — so a bare
// `remove /Tags` (or an `add /Tags` whose value omits the managed tags) tells the
// provider to drop the `aws:*` tags too, which AWS hard-rejects: "aws: prefixed tag key
// names are not allowed for external use" (reproduced live reverting an out-of-band tag
// on an AWS::SNS::Topic). cdkrd strips `aws:*` tags from the COMPARE side
// (stripAwsTagsDeep), so the finding value never carries them; the revert must re-attach
// them on the WRITE side. For any cc-kind op on the top-level `/Tags` pointer, rewrite it
// to an `add /Tags` whose value is the intended user tags MERGED WITH the live `aws:*`
// tags — so the provider leaves the managed tags untouched and only the user tag changes.
// A `remove` becomes `add []`-of-managed-only; an `add` keeps its value plus the managed
// tags. With no managed tags present (or no live model) the op is returned unchanged, so
// this never alters a tag revert that wasn't at risk. Only the top-level `/Tags` pointer is
// rewritten here (LIST-shaped, the {Key,Value}[] shape awsManagedTags understands). A NESTED
// map-tag key op (`/Tags/<key>`, e.g. AWS::SSM::Parameter) does NOT need this rewrite and
// passes through unchanged: a single-key `remove`/`add` leaves every OTHER key — including
// the live `aws:*` managed ones — in Cloud Control's read-modify-write model, so the
// provider never untags the managed keys (proven live on an SSM Parameter).
function asTagList(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}
// Rewrite ONE whole-property tag `add`/`remove` op so the revert re-attaches the live
// `aws:*` managed tags it would otherwise strip. `pointer` is the op's own `/<Name>`
// pointer and `liveTags` the live value read under that name — so this works for `/Tags`
// AND every service-specific tag property (#862), MAP- or LIST-shaped.
function preserveManagedTags(op: PatchOp, pointer: string, liveTags: unknown): PatchOp {
  // MAP-shaped tags (key->value, e.g. SSM Parameter Tags, Cognito UserPoolTags): the
  // managed tags are aws:* KEYS. A whole-map revert that dropped them -> AWS rejects
  // ("aws: prefixed tag key names are not allowed for external use"). Preserve them.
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
  // LIST-shaped tags ({Key,Value}[]): the managed tags are aws:* ELEMENTS.
  const managed = awsManagedTags(liveTags);
  if (managed.length === 0) return op; // nothing managed to protect — leave the op as-is
  // user (non-managed) tags the revert wants to KEEP: an `add` keeps its value's tags, a
  // `remove` keeps none — either way, drop any aws:* entry from the value (it should never
  // carry one, but be defensive) and re-attach the live managed set.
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
    // Only a WHOLE-PROPERTY tag pointer `/<Name>` where Name is a known tag property is
    // rewritten. A NESTED single-key op (`/Tags/<key>`, `/UserPoolTags/<key>`) passes
    // through unchanged: it leaves every OTHER key — including the live aws:* managed ones
    // — in Cloud Control's read-modify-write model, so the provider never untags them.
    const name = /^\/([^/]+)$/.exec(op.path)?.[1];
    if (name === undefined || !TAG_PROPERTY_NAMES.has(name)) return op;
    const rewritten = preserveManagedTags(op, op.path, liveRaw?.[name]);
    if (rewritten !== op) changed = true;
    return rewritten;
  });
  // Preserve the by-reference "nothing to protect" contract callers rely on (return the
  // exact input array when no op was rewritten).
  return changed ? out : ops;
}

// Service-echoed EMPTY sub-arrays that the service itself REJECTS when a Cloud Control
// UpdateResource re-sends them (#481): the CC read of a VpcLattice Rule echoes
// `Match.HttpMatch.HeaderMatches: []` for a rule declared with only a path match (the
// common shape), and the CC update handler folds its own read-back state into
// `UpdateRule` — which requires headerMatches to have >= 1 members. So ANY patch on such
// a rule, even a Priority-only revert, failed with "Value '[]' at
// 'match.httpMatch.headerMatches' failed to satisfy constraint" (reproduced live). The
// CFn schema does not annotate the constraint (no minItems on HeaderMatches), so the
// pointers are curated per type. An appended `remove` op drops the echoed empty array
// from the handler's desired state; the service treats an absent headerMatches as "no
// header matches", which is exactly what the empty echo meant.
// A pointer segment may be `*` — an ARRAY WILDCARD matching every index — so a husk that
// sits INSIDE an array element is reachable (#506: ImageBuilder DistributionConfiguration
// echoes `TargetAccountIds: []` inside EACH Distributions[i].AmiDistributionConfiguration,
// out of reach of a static object-only pointer). Each `*` fans the pointer out to one
// concrete pointer per live index.
// Resource types whose Cloud Control UpdateResource REJECTS ANY patch (e.g. a Tags schema
// with minItems:1 means a CC PUT can never validate), yet the registry schema HAS an update
// handler (so the #908/#1091 no-update-handler bar does not fire). A cc-kind revert of a path
// NOT covered by a type-specific SDK writer would emit a patch that always fails at apply with
// a raw error — bar it as notRevertable up front instead. KinesisVideo Stream / SignalingChannel
// are the known members; the 3 writer-covered paths (DataRetentionInHours / MessageTtlSeconds /
// StreamStorageConfiguration) stay revertable via their SDK writers (the exemption below). (#1313)
const CC_UPDATE_REJECTED_TYPES = new Set<string>([
  'AWS::KinesisVideo::Stream',
  'AWS::KinesisVideo::SignalingChannel',
]);

export const CC_UPDATE_REJECTED_EMPTY_PATHS: Record<string, readonly string[]> = {
  'AWS::VpcLattice::Rule': ['/Match/HttpMatch/HeaderMatches'],
  // ImageBuilder folds its own read-back state into UpdateDistributionConfiguration, and
  // the handler rejects the echoed `targetAccountIds: []` inside every distribution's
  // amiDistributionConfiguration — so ANY patch (even a Description-only revert) failed
  // with "The value supplied for parameter 'distributions[0].amiDistributionConfiguration.
  // targetAccountIds' is not valid" (reproduced live, 2026-07-03). Dropping the echoed
  // empty array lets the handler treat it as absent (no cross-account distribution), which
  // is what the empty echo meant. The CC read echoes the sibling FastLaunchConfigurations /
  // LaunchTemplateConfigurations arrays as `[]` too (corpus-observed), and they carry the
  // same "must be non-empty when present" shape — so they are included pre-emptively.
  // Stripping is a safe no-op regardless: the fail-safe gate only drops a live value that is
  // ALREADY an empty array (a populated array is real data and never touched), and an absent
  // array means "no config", exactly what the echoed `[]` meant. TargetAccountIds is the
  // live-proven rejection; the siblings guard against the same wall on a distribution that
  // sets one of them.
  'AWS::ImageBuilder::DistributionConfiguration': [
    '/Distributions/*/AmiDistributionConfiguration/TargetAccountIds',
    '/Distributions/*/FastLaunchConfigurations',
    '/Distributions/*/LaunchTemplateConfigurations',
  ],
  // Lambda EventInvokeConfig with no destinations configured (the common
  // `configureAsyncInvoke({ retryAttempts, maxEventAge })` shape): Cloud Control's read
  // echoes empty destination HUSKS `DestinationConfig: {OnSuccess: {}, OnFailure: {}}`, and
  // the CC update handler folds its own read-back state into the update — but the schema
  // requires a `Destination` inside each OnSuccess/OnFailure, so ANY patch (even a
  // MaximumRetryAttempts-only revert) failed with "required key [Destination] not found"
  // (#650, live-proven 2026-07-08). Unlike the array husks above these are empty OBJECTS
  // `{}`, so the strip gate below also drops an empty PLAIN OBJECT (not just an empty array).
  // Dropping the husk lets the handler treat the destination as absent (no destination),
  // which is exactly what the `{}` echo meant.
  'AWS::Lambda::EventInvokeConfig': [
    '/DestinationConfig/OnSuccess',
    '/DestinationConfig/OnFailure',
  ],
  // #1611: the SAME husk class on the EventSourceMapping itself — every stream-source
  // (DDB/Kinesis) mapping with no failure destination echoes `DestinationConfig:
  // {OnFailure: {}}` on read, and the CC update handler folds that read-back into ANY
  // patch (even a ParallelizationFactor-only revert), which Lambda rejects with "The
  // Destination field is required for an OnFailure configuration" (live-proven on the
  // #1608 revert-convergence probe, 2026-07-14).
  'AWS::Lambda::EventSourceMapping': ['/DestinationConfig/OnFailure'],
};
// Expand a JSON pointer that MAY contain `*` array-wildcard segments into a {pointer, value}
// pair for every matching live node. A `*` matches each index of an array node; a normal
// segment indexes an object. A wildcard-free pointer yields one pair (or none if a segment
// is absent). Pure.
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
// A schema-invalid EMPTY husk the service echoes on read but rejects when re-sent on an
// update: an empty ARRAY `[]` (VpcLattice / ImageBuilder above) or an empty PLAIN OBJECT
// `{}` (Lambda EventInvokeConfig DestinationConfig husks, #650). A populated array/object is
// real data and is NEVER dropped; an absent pointer needs no strip.
function isEmptyHusk(value: unknown): boolean {
  if (Array.isArray(value)) return value.length === 0;
  if (value !== null && typeof value === 'object') return Object.keys(value).length === 0;
  return false;
}

// Extra `remove` ops for a cc-kind item on a type in the table above. Fail-safe gates:
// the LIVE model must carry the pointer as an EMPTY husk (an empty array `[]` or empty
// object `{}` — a populated one is real data and is never dropped; an absent pointer needs
// no strip and a `remove` on it would itself fail), and no planned op may already rewrite
// the pointer or an ANCESTOR of it (such a rewrite replaces what lives there, so a trailing
// remove would target a path the patch may have just dropped).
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

// A JSON pointer carries a NUMERIC array-index segment when any `/`-separated segment is
// all digits (e.g. `/CacheBehaviors/0/ViewerProtocolPolicy` -> the `0`). Such a pointer
// is POSITIONAL: it addresses "whatever element sits at index N right now", not a stable
// identity. If the live array shifted between when classify computed the index and when
// the user confirms the revert (a prepend/reorder in a same-length object array during the
// confirm-prompt window), an op at `/Prop/0/Sub` silently lands on a DIFFERENT element and
// corrupts a sibling (#762).
export function hasArrayIndexSegment(pointer: string): boolean {
  return pointer.split('/').some((seg) => /^\d+$/.test(seg));
}

// Resolve the value at a concrete (wildcard-free) RFC6902 JSON pointer against a model,
// returning a sentinel when the pointer does not resolve — so a genuine `null` value is
// distinguished from an ABSENT one. Unlike expandPointer (which walks `*` wildcards and only
// descends OBJECT keys), this walks LITERAL numeric array-index segments too, as an
// index-bearing revert pointer (`/Rules/0/GroupSet`) requires. Each pointer segment is
// RFC6901-unescaped (`~1` -> `/`, `~0` -> `~`).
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
 * Serialize a RevertItem's ops to an RFC6902 PatchDocument string for Cloud Control.
 *
 * #762: the Cloud Control path had no analogue of the SDK-writer guard (writers.ts
 * `desiredModel` re-reads + re-canonicalizes the live model so an indexed op lands on the
 * SAME element classify diffed). For an INDEX-BEARING pointer we emit a preceding RFC6902
 * `test` precondition asserting the addressed location still equals the value classify saw.
 * Cloud Control accepts standard RFC6902 and evaluates `test` atomically before the mutation,
 * so a shifted index makes it REJECT the whole patch instead of writing the wrong element —
 * fail-closed, the same intent as the writer-path re-read. Scalar non-indexed pointers carry
 * no aliasing risk (a named property is stable regardless of array order), so they get NO
 * `test` op — the patch stays minimal.
 *
 * #853: the `test` value must come from the RAW live model, NOT `op.prior` (= the finding's
 * canonicalized `f.actual`). Findings are built from `normalizeLiveModel` output — aws:* tags
 * stripped, readOnly/writeOnly paths stripped, `canonicalizeIdArraysDeep` sorts sg-/subnet-id
 * arrays, policy documents canonicalized, WAF `SearchString` base64-decoded. Cloud Control,
 * however, evaluates `test` against its RAW resource model. Whenever normalization transformed
 * the value at (or under) the tested pointer, asserting the canonical value against the raw
 * model fails though nothing raced (LIVE-confirmed on AWS::ECR::RegistryPolicy: the Action
 * array is canonicalize-SORTED vs the raw model's append-last order) → the whole patch is
 * rejected → revert of genuine drift always fails. So resolve the test value from the raw
 * live model passed by the apply path (the same UN-stripped `liveByLogical` model the
 * tag-preserving / empty-husk-strip paths already use). Fall back to `op.prior` only when the
 * raw model is unavailable (offline / no gather) or the pointer does not resolve against it
 * (then the index has genuinely shifted and the guard should still fire and fail-close).
 */
export function toPatchDocument(
  item: RevertItem,
  // The RAW live model for this resource. Defaults to the model carried on the item by
  // buildRevertPlan (from `opts.liveByLogical`), so the apply path calls `toPatchDocument(item)`
  // unchanged; an explicit arg is only for tests / callers without a built plan.
  liveRaw: Record<string, unknown> | undefined = item.liveRaw
): string {
  const doc: { op: string; path: string; value?: unknown }[] = [];
  for (const { op, path, value, prior } of item.ops) {
    // Guard only index-bearing pointers, and only when we know the value classify diffed
    // against (`prior` = f.actual). A `test` with an `undefined` value is meaningless
    // (RFC6902 has no "undefined"): skip it rather than assert an absent value.
    if (hasArrayIndexSegment(path) && prior !== undefined) {
      // Prefer the RAW value at the pointer; the canonicalized `prior` mismatches CC's raw
      // model whenever normalization transformed the subtree (#853). If the raw model is
      // absent, or the pointer doesn't resolve (index shifted away), keep `prior` so the
      // precondition still fails-closed rather than silently dropping the guard.
      const rawValue = liveRaw ? rawValueAtPointer(liveRaw, path) : POINTER_ABSENT;
      const testValue = rawValue === POINTER_ABSENT ? prior : rawValue;
      doc.push({ op: 'test', path, value: testValue });
    }
    doc.push(op === 'remove' ? { op, path } : { op, path, value });
  }
  return JSON.stringify(doc);
}
