export type Tier =
  | 'deleted'
  | 'added'
  | 'declared'
  | 'undeclared'
  | 'atDefault'
  | 'generated'
  | 'ignored'
  | 'readGap'
  | 'unresolved'
  | 'skipped';

export interface Finding {
  tier: Tier;
  logicalId: string;
  physicalId?: string | undefined;
  constructPath?: string | undefined;
  resourceType: string;
  path: string;
  desired?: unknown;
  actual?: unknown;
  note?: string;
  hint?: string;
  unrecorded?: boolean;
  newSchemaProperty?: boolean;
  attributeKey?: string;
  nested?: boolean;
  freeFormKey?: boolean;
  arrayDelta?: ArrayDelta;
  // Added tier only: the full live model was unreadable, so `actual` is only an identity snippet.
  // Never snapshot it or report it as changed since record.
  modelReadFailed?: boolean;
  deployedSourceHash?: string;
  parentLogicalId?: string | undefined;
  parentResourceType?: string | undefined;
  // A write-only readGap must not disqualify the resource from completeResources.
  writeOnly?: boolean;
  // Value was read but cannot be compared; must not disqualify the resource from
  // completeResources.
  compareOnly?: boolean;
  readFailed?: boolean;
  acknowledgedBy?: string;
  // 'unresolved' means sibling-managed policies remain in the live array; revert must refuse or it
  // deletes real IAM grants.
  siblingPolicyNames?: 'unresolved' | undefined;
  autoscalerGoverned?: boolean | undefined;
  ecsBlueGreenGoverned?: boolean | undefined;
  // Index is the sorted position, not the live one: revert must replace this whole array, never
  // index-patch.
  wholeArrayRevert?: { path: string; value: unknown } | undefined;
  // Pre-ignore tier; completeness demotion applies only when it was `undeclared`.
  ignoredFrom?: Tier | undefined;
}

export interface ArrayDelta {
  identityField: string;
  added: { id: string; value: unknown }[];
  removed: { id: string; value: unknown }[];
  changed: { id: string; recorded: unknown; actual: unknown }[];
}

export interface SchemaInfo {
  readOnly: Set<string>;
  writeOnly: Set<string>;
  createOnly: Set<string>;
  readOnlyPaths: string[];
  writeOnlyPaths: string[];
  createOnlyPaths: string[];
  conditionalCreateOnlyPaths?: string[];
  defaults: Record<string, unknown>;
  defaultPaths: Record<string, unknown>;
  unorderedScalarPaths?: string[];
  unorderedObjectArrayPaths?: string[];
  freeFormMapPaths?: string[];
  propertyTransforms?: Record<string, string>;
  // undefined means no handlers block or no schema (unknown): revert must not bar on it.
  updatable?: boolean | undefined;
  // false means a schema without any handlers block (revert bars it); undefined means schema
  // unavailable (must not bar).
  hasHandlers?: boolean | undefined;
  propertyNames?: string[];
  propertyPaths?: string[];
}

export interface ResolverContext {
  params: Record<string, string | string[]>;

  pseudo: Record<string, string>;
  conditions: Record<string, unknown>;
  physIds: Record<string, string>;
  liveAttrs: Record<string, Record<string, unknown>>;
  typeOf?: Record<string, string>;
  declaredRawProps?: Record<string, Record<string, unknown>>;
  mappings: Record<string, Record<string, Record<string, unknown>>>;
  exports: Record<string, string>;
  // Keyed by full SSM parameter name (`/cdk/exports/...`, the GetAtt attribute); a missing name
  // stays UNRESOLVED.
  crossRegionExports?: Record<string, string>;
  condCache: Map<string, unknown>;
}

export interface DesiredResource {
  logicalId: string;
  resourceType: string;
  physicalId?: string | undefined;
  constructPath?: string | undefined;
  declared: Record<string, unknown>;
  declaredRaw?: Record<string, unknown>;
  // IAM inline policy names owned by sibling AWS::IAM::Policy; 'unresolved' suppresses the whole
  // live Policies property.
  siblingPolicyNames?: string[] | 'unresolved' | undefined;
  hasSiblingCapacityProviders?: boolean | undefined;
}
