const ALWAYS_STRIPPED = new Set<string>([
  'CreationDate',
  'CreationTime',
  'CreatedTime',
  'CreatedDate',
  'CreatedAt',
  'LastModifiedDate',
  'LastModifiedTime',
  'LastModified',
  'LastUpdatedTime',
  'LastUpdatedDate',
  'UpdatedAt',
  'OwnerId',
  'OwnerAccountId',
  'CreatedBy',
  'OwnerArn',
  'RevisionId',
  'LastUpdateStatus',
  'LastUpdateStatusReason',
  'LastUpdateStatusReasonCode',
  'StackId',
  'PhysicalResourceId',
  'LogicalResourceId',
]);

// Keys inside these maps are user data, so never strip them by name.
export const FREE_FORM_MAP_PARENTS = new Set([
  'Variables',
  'Parameters',
  'DefaultArguments',
  'DockerLabels',
  'Labels',
  'Tags',
  'UserPoolTags',
  'BackupPlanTags',
  'BackupVaultTags',
  'RecoveryPointTags',
  'TieringConfigurationTags',
  'TestAliasTags',
]);

// AWS adds `aws:*` tags to these service-specific tag properties too, so treat them like `Tags`.
export const TAG_PROPERTY_NAMES: ReadonlySet<string> = new Set([
  'Tags',
  'UserPoolTags',
  'BackupPlanTags',
  'BackupVaultTags',
  'RecoveryPointTags',
  'IdentityPoolTags',
  'BotTags',
  'ResourceTags',
  'FileSystemTags',
  'HostedZoneTags',
  'TieringConfigurationTags',
  'FrameworkTags',
  'ReportPlanTags',
  'PipelineTags',
  'AccessPointTags',
  'BotAliasTags',
  'HealthCheckTags',
  'TestBotAliasTags',
  'TestAliasTags',
]);

// Seed freeFormSeed true when awsProps is itself the content of a free-form user map (baseline
// fragments).
export function stripCcApiAwsManagedFields(
  awsProps: Record<string, unknown>,
  freeFormSeed = false
): Record<string, unknown> {
  return stripWalk(awsProps, freeFormSeed) as Record<string, unknown>;
}

// The free-form flag is sticky down the subtree. Timestamp name match stays anchored so user
// fields are never stripped.
const MANAGED_TIMESTAMP_NAME =
  /^(creation|created|create|lastmodified|lastupdated|lastupdate|modification|modified|updated|update)(date|time|timestamp|at)$/;
function isManagedTimestampName(key: string): boolean {
  return MANAGED_TIMESTAMP_NAME.test(key.toLowerCase().replace(/[^a-z0-9]/g, ''));
}
function stripWalk(value: unknown, freeForm: boolean): unknown {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    const mapped = value.map((v) => stripWalk(v, freeForm));
    // Services echo `null` array elements as read artifacts (S3 `TagFilters: [null]`); keep them
    // only in user maps.
    return freeForm ? mapped : mapped.filter((v) => v !== null && v !== undefined);
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, child] of Object.entries(value as Record<string, unknown>)) {
      if (!freeForm && (ALWAYS_STRIPPED.has(k) || isManagedTimestampName(k))) continue;
      out[k] = stripWalk(child, freeForm || FREE_FORM_MAP_PARENTS.has(k));
    }
    return out;
  }
  return value;
}

export const STRIPPED_FIELDS_FOR_TEST: ReadonlySet<string> = ALWAYS_STRIPPED;
