// Enumerate children via service SDKs: CC ListResources is unsupported for some types (ApiGateway
// Resource/Method).
import {
  APIGatewayClient,
  type Authorizer as ApiGwAuthorizer,
  type GatewayResponse as ApiGwGatewayResponse,
  GetAuthorizersCommand,
  GetGatewayResponsesCommand,
  GetModelsCommand,
  GetRequestValidatorsCommand,
  GetResourcesCommand,
  GetStagesCommand as GetRestStagesCommand,
  type Model as ApiGwModel,
  type RequestValidator as ApiGwRequestValidator,
  type Resource as ApiGwResource,
  type Stage as ApiGwRestStage,
} from '@aws-sdk/client-api-gateway';
import {
  AppConfigClient,
  type ConfigurationProfileSummary as AppConfigConfigurationProfile,
  type Environment as AppConfigEnvironment,
  ListConfigurationProfilesCommand,
  ListEnvironmentsCommand,
} from '@aws-sdk/client-appconfig';
import {
  ApplicationAutoScalingClient,
  DescribeScalingPoliciesCommand,
  type ScalingPolicy as AasScalingPolicy,
  type ServiceNamespace as AasServiceNamespace,
} from '@aws-sdk/client-application-auto-scaling';
import {
  type ApiKey as AppSyncApiKey,
  AppSyncClient,
  type DataSource as AppSyncDataSource,
  type FunctionConfiguration as AppSyncFunctionConfiguration,
  ListApiKeysCommand,
  ListDataSourcesCommand,
  ListFunctionsCommand as ListAppSyncFunctionsCommand,
  ListResolversCommand,
  ListTypesCommand,
  type Resolver as AppSyncResolver,
} from '@aws-sdk/client-appsync';
import {
  ApiGatewayV2Client,
  type Authorizer as ApiGwV2Authorizer,
  GetAuthorizersCommand as GetV2AuthorizersCommand,
  GetIntegrationsCommand,
  GetRoutesCommand,
  GetStagesCommand,
  type Integration as ApiGwV2Integration,
  type Route as ApiGwV2Route,
  type Stage as ApiGwV2Stage,
} from '@aws-sdk/client-apigatewayv2';
import {
  AutoScalingClient,
  DescribeLifecycleHooksCommand,
  DescribeScheduledActionsCommand,
  type LifecycleHook as AsgLifecycleHook,
  type ScheduledUpdateGroupAction as AsgScheduledUpdateGroupAction,
} from '@aws-sdk/client-auto-scaling';
import { CodeDeployClient, ListDeploymentGroupsCommand } from '@aws-sdk/client-codedeploy';
import {
  CloudWatchLogsClient,
  DescribeMetricFiltersCommand,
  DescribeSubscriptionFiltersCommand,
  type MetricFilter as CwlMetricFilter,
  type SubscriptionFilter as CwlSubscriptionFilter,
} from '@aws-sdk/client-cloudwatch-logs';
import {
  CognitoIdentityProviderClient,
  DescribeUserPoolCommand,
  type GroupType,
  ListGroupsCommand,
  ListIdentityProvidersCommand,
  ListResourceServersCommand,
  ListUserPoolClientsCommand,
  type ProviderDescription,
  type ResourceServerType,
  type UserPoolClientDescription,
} from '@aws-sdk/client-cognito-identity-provider';
import {
  DescribeFlowLogsCommand,
  DescribeInternetGatewaysCommand,
  DescribeNatGatewaysCommand,
  DescribeNetworkAclsCommand,
  DescribeRouteTablesCommand,
  DescribeSecurityGroupsCommand,
  DescribeSubnetsCommand,
  DescribeTransitGatewayAttachmentsCommand,
  DescribeTransitGatewayRouteTablesCommand,
  DescribeVpcEndpointsCommand,
  DescribeVpcsCommand,
  EC2Client,
  type FlowLog as Ec2FlowLog,
  type InternetGateway as Ec2InternetGateway,
  type NatGateway as Ec2NatGateway,
  type NetworkAcl as Ec2NetworkAcl,
  type NetworkAclEntry as Ec2NetworkAclEntry,
  type Route as Ec2Route,
  type RouteTable as Ec2RouteTable,
  type RouteTableAssociation as Ec2RouteTableAssociation,
  type SecurityGroup as Ec2SecurityGroup,
  type Subnet as Ec2Subnet,
  type Tag as Ec2Tag,
  type TransitGatewayAttachment as Ec2TransitGatewayAttachment,
  type TransitGatewayRouteTable as Ec2TransitGatewayRouteTable,
  type Vpc as Ec2Vpc,
  type VpcEndpoint as Ec2VpcEndpoint,
} from '@aws-sdk/client-ec2';
import { ECSClient, ListServicesCommand } from '@aws-sdk/client-ecs';
import {
  DescribeMountTargetsCommand,
  EFSClient,
  type MountTargetDescription,
} from '@aws-sdk/client-efs';
import {
  type ApplicationVersionDescription as EbApplicationVersionDescription,
  DescribeApplicationsCommand,
  DescribeApplicationVersionsCommand,
  ElasticBeanstalkClient,
} from '@aws-sdk/client-elastic-beanstalk';
import {
  DescribeListenersCommand,
  DescribeRulesCommand,
  ElasticLoadBalancingV2Client,
  type Listener as Elbv2Listener,
  type Rule as Elbv2Rule,
} from '@aws-sdk/client-elastic-load-balancing-v2';
import {
  EventBridgeClient,
  ListRulesCommand,
  type Rule as EventBridgeRule,
} from '@aws-sdk/client-eventbridge';
import { GetTablesCommand, GlueClient, type Table as GlueTable } from '@aws-sdk/client-glue';
import {
  type Destination as GuardDutyDestination,
  GuardDutyClient,
  ListFiltersCommand,
  ListIPSetsCommand,
  ListPublishingDestinationsCommand,
  ListThreatEntitySetsCommand,
  ListThreatIntelSetsCommand,
  ListTrustedEntitySetsCommand,
} from '@aws-sdk/client-guardduty';
import {
  type AliasListEntry,
  type GrantListEntry,
  KMSClient,
  ListAliasesCommand,
  ListGrantsCommand,
} from '@aws-sdk/client-kms';
import {
  type AliasConfiguration as LambdaAliasConfiguration,
  type EventSourceMappingConfiguration,
  type FunctionConfiguration as LambdaVersionConfiguration,
  type FunctionUrlConfig,
  GetPolicyCommand as LambdaGetPolicyCommand,
  LambdaClient,
  ListAliasesCommand as ListLambdaAliasesCommand,
  ListEventSourceMappingsCommand,
  ListFunctionUrlConfigsCommand,
  ListVersionsByFunctionCommand,
} from '@aws-sdk/client-lambda';
import {
  DescribeDomainsCommand,
  ListDomainNamesCommand,
  OpenSearchClient,
} from '@aws-sdk/client-opensearch';
import {
  type DBInstance as RdsDBInstance,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  RDSClient,
} from '@aws-sdk/client-rds';
import {
  ListResourceRecordSetsCommand,
  type ResourceRecordSet,
  Route53Client,
} from '@aws-sdk/client-route-53';
import { GetBucketPolicyCommand, S3Client } from '@aws-sdk/client-s3';
import {
  GetResourcePolicyCommand as SecretsGetResourcePolicyCommand,
  SecretsManagerClient,
} from '@aws-sdk/client-secrets-manager';
import {
  DescribeMaintenanceWindowTargetsCommand,
  DescribeMaintenanceWindowTasksCommand,
  type MaintenanceWindowTarget as SsmMaintenanceWindowTarget,
  type MaintenanceWindowTask as SsmMaintenanceWindowTask,
  SSMClient,
} from '@aws-sdk/client-ssm';
import {
  GetTopicAttributesCommand,
  ListSubscriptionsByTopicCommand,
  SNSClient,
  type Subscription as SnsSubscription,
} from '@aws-sdk/client-sns';
import { GetQueueAttributesCommand, SQSClient } from '@aws-sdk/client-sqs';
import { READ_RETRY } from './client-config.js';
import { hasUnresolved, UNRESOLVED } from '../normalize/intrinsic-resolver.js';
import type { Desired } from '../desired/template-adapter.js';
import type { DesiredResource } from '../types.js';

// An UNRESOLVED parent ref must count as a match, or a declared child is flagged added and offered
// for deletion.
function parentRefMatches(declaredValue: unknown, ...candidates: (string | undefined)[]): boolean {
  if (declaredValue === UNRESOLVED || hasUnresolved(declaredValue)) return true;
  return candidates.some((c) => c !== undefined && declaredValue === c);
}

// Strips only a qualifier after the function name; alias/version-bound children declare a
// qualified FunctionName.
export function unqualifiedFunctionRef(ref: unknown): unknown {
  if (typeof ref !== 'string') return ref;
  if (ref.startsWith('arn:')) {
    const seg = ref.split(':');
    if (seg.length >= 8 && seg[5] === 'function') return seg.slice(0, 7).join(':');
    return ref;
  }
  // Partial ARN `<account>:function:NAME` is a valid FunctionName; the colon split below would
  // reduce it to the account id.
  const partial = ref.match(/^\d{12}:function:([^:]+)/);
  if (partial) return partial[1];
  const i = ref.indexOf(':');
  return i === -1 ? ref : ref.slice(0, i);
}

function lambdaFunctionRefMatches(
  declaredValue: unknown,
  ...candidates: (string | undefined)[]
): boolean {
  const declaredUnqualified = unqualifiedFunctionRef(declaredValue);
  return parentRefMatches(
    declaredUnqualified,
    ...candidates.map((c) => (c === undefined ? undefined : (unqualifiedFunctionRef(c) as string)))
  );
}

export interface AddedChild {
  resourceType: string;
  identifier: string;
  label: string;
  live: Record<string, unknown>;
  // Defaults to identifier; set when the CFn physical id differs from the CC primaryIdentifier.
  siblingLookupId?: string | undefined;
  // SNS subscription ARNs always look local (topic's scope); owner/endpoint reveal a foreign stack
  // and must downgrade to unverified.
  ownerAccountId?: string | undefined;
  scopeArns?: string[] | undefined;
  // Set for global-service children: the owning stack may be in another region, so a local
  // not-managed result is not definitive.
  crossRegionSibling?: boolean | undefined;
}

export interface EnumeratorContext {
  parent: DesiredResource;
  desired: Desired;
  region: string;
}

export type ChildEnumerator = (ctx: EnumeratorContext) => Promise<AddedChild[]>;

export const CHILD_ENUMERATORS: Record<string, ChildEnumerator> = {
  'AWS::S3::Bucket': enumerateS3BucketChildren,
  'AWS::SQS::Queue': enumerateSqsQueueChildren,
  'AWS::SecretsManager::Secret': enumerateSecretsManagerSecretChildren,
  'AWS::ApiGateway::RestApi': enumerateRestApiChildren,
  'AWS::ApiGatewayV2::Api': enumerateHttpApiChildren,
  'AWS::SNS::Topic': enumerateSnsTopicChildren,
  'AWS::Lambda::Function': enumerateLambdaFunctionChildren,
  'AWS::Events::EventBus': enumerateEventBusChildren,
  'AWS::Cognito::UserPool': enumerateUserPoolChildren,
  'AWS::AppSync::GraphQLApi': enumerateGraphQLApiChildren,
  'AWS::Logs::LogGroup': enumerateLogGroupChildren,
  'AWS::ElasticLoadBalancingV2::LoadBalancer': enumerateLoadBalancerChildren,
  'AWS::ElasticLoadBalancingV2::Listener': enumerateListenerChildren,
  'AWS::EC2::VPC': enumerateVpcChildren,
  'AWS::EC2::RouteTable': enumerateRouteTableChildren,
  'AWS::EC2::NetworkAcl': enumerateNetworkAclChildren,
  'AWS::ECS::Cluster': enumerateEcsClusterChildren,
  'AWS::KMS::Key': enumerateKmsKeyChildren,
  'AWS::AppConfig::Application': enumerateAppConfigApplicationChildren,
  'AWS::EFS::FileSystem': enumerateEfsFileSystemChildren,
  'AWS::RDS::DBCluster': enumerateRdsClusterChildren,
  'AWS::Route53::HostedZone': enumerateRoute53HostedZoneChildren,
  'AWS::AutoScaling::AutoScalingGroup': enumerateAutoScalingGroupChildren,
  'AWS::Glue::Database': enumerateGlueDatabaseChildren,
  'AWS::EC2::TransitGateway': enumerateTransitGatewayChildren,
  'AWS::GuardDuty::Detector': enumerateGuardDutyDetectorChildren,
  'AWS::SSM::MaintenanceWindow': enumerateMaintenanceWindowChildren,
  'AWS::ApplicationAutoScaling::ScalableTarget': enumerateScalableTargetChildren,
  'AWS::CodeDeploy::Application': enumerateCodeDeployApplicationChildren,
  'AWS::ElasticBeanstalk::Application': enumerateElasticBeanstalkApplicationChildren,
};

export interface ApiGatewayChildInput {
  apiId: string;
  rootResourceId?: string | undefined;
  declaredResourceIds: string[];
  declaredMethodKeys: string[];
  liveResources: { id: string; path?: string | undefined; live?: Record<string, unknown> }[];
  liveMethodsByResource: Record<string, { httpMethod: string; live?: Record<string, unknown> }[]>;
  bodyDefined?: boolean | undefined;
  // Spec-declared paths/method keys; null = unreadable Body, so skip the diff (never flag
  // spec-created children).
  specChildren?: { paths: Set<string>; methods: Set<string> } | null | undefined;
}

function normalizeApiPath(p: string): string {
  let out = p.startsWith('/') ? p : `/${p}`;
  if (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

const OPENAPI_HTTP_VERBS = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options']);

export function deriveSpecRestApiPaths(
  body: unknown
): { paths: Set<string>; methods: Set<string> } | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const rawPaths = (body as Record<string, unknown>).paths;
  if (typeof rawPaths !== 'object' || rawPaths === null || Array.isArray(rawPaths)) return null;
  const paths = new Set<string>();
  const methods = new Set<string>();
  for (const [rawKey, ops] of Object.entries(rawPaths as Record<string, unknown>)) {
    const norm = normalizeApiPath(rawKey);
    const segs = norm.split('/').filter((s) => s.length > 0);
    paths.add('/');
    let acc = '';
    for (const s of segs) {
      acc = `${acc}/${s}`;
      paths.add(acc);
    }
    if (typeof ops === 'object' && ops !== null && !Array.isArray(ops)) {
      for (const opKey of Object.keys(ops as Record<string, unknown>)) {
        const lower = opKey.toLowerCase();
        if (OPENAPI_HTTP_VERBS.has(lower)) {
          methods.add(`${norm}|${lower.toUpperCase()}`);
        } else if (lower === 'x-amazon-apigateway-any-method') {
          methods.add(`${norm}|ANY`);
        }
      }
    }
  }
  return { paths, methods };
}

export function isBodyDefinedRestApi(declared: Record<string, unknown>): boolean {
  return declared.Body != null || declared.BodyS3Location != null;
}

export function diffApiGatewayChildren(input: ApiGatewayChildInput): AddedChild[] {
  const {
    apiId,
    rootResourceId,
    declaredResourceIds,
    declaredMethodKeys,
    liveResources,
    liveMethodsByResource,
    bodyDefined,
    specChildren,
  } = input;
  if (bodyDefined && !specChildren) return [];
  // Match root by path too: rootResourceId may be unresolved, and flagging `/` added would let
  // revert delete the API root.
  const liveRootId = liveResources.find((r) => r.path === '/')?.id;
  const declaredResources = new Set(declaredResourceIds);
  if (rootResourceId) declaredResources.add(rootResourceId);
  if (liveRootId) declaredResources.add(liveRootId);
  const declaredMethods = new Set(declaredMethodKeys);

  const pathOf = new Map<string, string>();
  for (const r of liveResources) pathOf.set(r.id, r.path ?? r.id);
  if (rootResourceId && !pathOf.has(rootResourceId)) pathOf.set(rootResourceId, '/');

  const added: AddedChild[] = [];
  const addedResourceIds = new Set<string>();
  for (const r of liveResources) {
    if (declaredResources.has(r.id)) continue;
    if (specChildren) {
      const normPath = r.path != null ? normalizeApiPath(r.path) : undefined;
      if (normPath != null && specChildren.paths.has(normPath)) continue;
    }
    addedResourceIds.add(r.id);
    added.push({
      resourceType: 'AWS::ApiGateway::Resource',
      identifier: `${apiId}|${r.id}`,
      label: pathOf.get(r.id) ?? r.id,
      live: r.live ?? {},
    });
  }

  for (const [resourceId, methods] of Object.entries(liveMethodsByResource)) {
    if (addedResourceIds.has(resourceId)) continue;
    // With no rootResourceId, declared root methods are unresolved, so do not diff methods on the
    // live root.
    if (!rootResourceId && resourceId === liveRootId) continue;
    for (const m of methods) {
      if (specChildren) {
        // CORS can add OPTIONS beyond the spec; an unknown resource path is suppressed too.
        if (m.httpMethod === 'OPTIONS') continue;
        const resPath = pathOf.get(resourceId);
        if (resPath === undefined) continue;
        const normResPath = normalizeApiPath(resPath);
        if (specChildren.methods.has(`${normResPath}|${m.httpMethod}`)) continue;
      } else if (declaredMethods.has(`${resourceId}|${m.httpMethod}`)) {
        continue;
      }
      added.push({
        resourceType: 'AWS::ApiGateway::Method',
        identifier: `${apiId}|${resourceId}|${m.httpMethod}`,
        label: `${m.httpMethod} ${pathOf.get(resourceId) ?? resourceId}`,
        live: m.live ?? {},
      });
    }
  }
  return added;
}

async function getAllResources(client: APIGatewayClient, apiId: string): Promise<ApiGwResource[]> {
  const out: ApiGwResource[] = [];
  let position: string | undefined;
  do {
    const res = await client.send(
      new GetResourcesCommand({ restApiId: apiId, embed: ['methods'], limit: 500, position })
    );
    out.push(...(res.items ?? []));
    position = res.position;
  } while (position);
  return out;
}

export async function enumerateRestApiChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const apiId = parent.physicalId;
  if (!apiId) return [];

  const restApiLive = desired.ctx.liveAttrs[parent.logicalId] ?? {};
  const rootResourceId =
    typeof restApiLive.RootResourceId === 'string' ? restApiLive.RootResourceId : undefined;

  // Body import materializes resources, methods, authorizers, models, validators and gateway
  // responses, but not stages.
  const bodyDefined = isBodyDefinedRestApi(parent.declared);

  const declaredResourceIds: string[] = [];
  const declaredMethodKeys: string[] = [];
  for (const r of desired.resources) {
    if (!parentRefMatches(r.declared.RestApiId, apiId)) continue;
    if (r.resourceType === 'AWS::ApiGateway::Resource' && r.physicalId) {
      declaredResourceIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::ApiGateway::Method') {
      const rid = r.declared.ResourceId;
      const hm = r.declared.HttpMethod;
      if (typeof rid === 'string' && typeof hm === 'string') {
        declaredMethodKeys.push(`${rid}|${hm}`);
      }
    }
  }

  const declaredAuthorizerIds: string[] = [];
  const declaredModelNames: string[] = [];
  const declaredValidatorIds: string[] = [];
  const declaredResponseTypes: string[] = [];
  let gatewayResponseTypeUnresolved = false;
  let deploymentStageUnresolved = false;
  // A Deployment's StageName also creates and owns that stage.
  const declaredStageNames: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::ApiGateway::Authorizer' &&
      parentRefMatches(r.declared.RestApiId, apiId) &&
      r.physicalId
    ) {
      declaredAuthorizerIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::ApiGateway::Model' &&
      parentRefMatches(r.declared.RestApiId, apiId)
    ) {
      const name = typeof r.declared.Name === 'string' ? r.declared.Name : r.physicalId;
      if (name) declaredModelNames.push(name);
    } else if (
      r.resourceType === 'AWS::ApiGateway::RequestValidator' &&
      parentRefMatches(r.declared.RestApiId, apiId) &&
      r.physicalId
    ) {
      declaredValidatorIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::ApiGateway::GatewayResponse' &&
      parentRefMatches(r.declared.RestApiId, apiId)
    ) {
      if (r.declared.ResponseType === UNRESOLVED || hasUnresolved(r.declared.ResponseType)) {
        gatewayResponseTypeUnresolved = true;
      } else if (typeof r.declared.ResponseType === 'string') {
        declaredResponseTypes.push(r.declared.ResponseType);
      }
    } else if (
      r.resourceType === 'AWS::ApiGateway::Stage' &&
      parentRefMatches(r.declared.RestApiId, apiId)
    ) {
      const name = typeof r.declared.StageName === 'string' ? r.declared.StageName : r.physicalId;
      if (name) declaredStageNames.push(name);
    } else if (
      r.resourceType === 'AWS::ApiGateway::Deployment' &&
      parentRefMatches(r.declared.RestApiId, apiId)
    ) {
      if (r.declared.StageName === UNRESOLVED || hasUnresolved(r.declared.StageName)) {
        deploymentStageUnresolved = true;
      } else if (typeof r.declared.StageName === 'string') {
        declaredStageNames.push(r.declared.StageName);
      }
    }
  }

  const specChildren = bodyDefined ? deriveSpecRestApiPaths(parent.declared.Body) : null;

  const client = new APIGatewayClient({ region, ...READ_RETRY });
  const items = bodyDefined && !specChildren ? [] : await getAllResources(client, apiId);
  const liveResources = items
    .filter((i): i is ApiGwResource & { id: string } => typeof i.id === 'string')
    .map((i) => ({ id: i.id, path: i.path, live: { Path: i.path, PathPart: i.pathPart } }));
  const liveMethodsByResource: Record<
    string,
    { httpMethod: string; live?: Record<string, unknown> }[]
  > = {};
  for (const i of items) {
    if (typeof i.id !== 'string') continue;
    liveMethodsByResource[i.id] = Object.keys(i.resourceMethods ?? {}).map((httpMethod) => ({
      httpMethod,
      live: { HttpMethod: httpMethod, ResourceId: i.id, Path: i.path },
    }));
  }

  const resourceAndMethodAdded = diffApiGatewayChildren({
    apiId,
    rootResourceId,
    declaredResourceIds,
    declaredMethodKeys,
    liveResources,
    liveMethodsByResource,
    bodyDefined,
    specChildren,
  });

  const authorizers = bodyDefined ? [] : await getAllAuthorizers(client, apiId);
  const liveAuthorizers = authorizers
    .filter((a): a is ApiGwAuthorizer & { id: string } => typeof a.id === 'string')
    .map((a) => ({ id: a.id, label: a.name ?? a.id }));
  const authorizerAdded = diffApiGatewayAuthorizers({
    apiId,
    declaredAuthorizerIds,
    liveAuthorizers,
    bodyDefined,
  });

  const models = bodyDefined ? [] : await getAllModels(client, apiId);
  const liveModels = models
    .filter((m): m is ApiGwModel & { name: string } => typeof m.name === 'string')
    .map((m) => ({ name: m.name, label: m.name }));
  const modelAdded = diffApiGatewayModels({ apiId, declaredModelNames, liveModels, bodyDefined });

  const validators = bodyDefined ? [] : await getAllRequestValidators(client, apiId);
  const liveValidators = validators
    .filter((v): v is ApiGwRequestValidator & { id: string } => typeof v.id === 'string')
    .map((v) => ({ id: v.id, label: v.name ?? v.id }));
  const validatorAdded = diffApiGatewayRequestValidators({
    apiId,
    declaredValidatorIds,
    liveValidators,
    bodyDefined,
  });

  const gatewayResponses = bodyDefined ? [] : await getAllGatewayResponses(client, apiId);
  const liveResponseTypes = gatewayResponses
    .filter(
      (g): g is ApiGwGatewayResponse & { responseType: string } =>
        typeof g.responseType === 'string'
    )
    .map((g) => ({ type: g.responseType, label: g.responseType }));
  const gatewayResponseAdded = diffApiGatewayGatewayResponses({
    apiId,
    declaredResponseTypes,
    liveResponseTypes,
    hasUnresolvedDeclaredResponseType: gatewayResponseTypeUnresolved,
    bodyDefined,
  });

  const stages = await getAllStages(client, apiId);
  const liveStages = stages
    .filter((s): s is ApiGwRestStage & { stageName: string } => typeof s.stageName === 'string')
    .map((s) => ({ name: s.stageName, label: s.stageName }));
  const stageAdded = diffApiGatewayStages({
    apiId,
    declaredStageNames,
    liveStages,
    unresolvedDeploymentStage: deploymentStageUnresolved,
  });

  return [
    ...resourceAndMethodAdded,
    ...authorizerAdded,
    ...modelAdded,
    ...validatorAdded,
    ...gatewayResponseAdded,
    ...stageAdded,
  ];
}

export function diffApiGatewayStages(input: {
  apiId: string;
  declaredStageNames: string[];
  liveStages: { name: string; label?: string | undefined }[];
  unresolvedDeploymentStage?: boolean | undefined;
}): AddedChild[] {
  const { apiId, declaredStageNames, liveStages } = input;
  if (input.unresolvedDeploymentStage) return [];
  const declared = new Set(declaredStageNames);
  const added: AddedChild[] = [];
  for (const s of liveStages) {
    if (declared.has(s.name)) continue;
    added.push({
      resourceType: 'AWS::ApiGateway::Stage',
      identifier: `${apiId}|${s.name}`,
      label: s.label ?? s.name,
      live: { StageName: s.name, RestApiId: apiId },
    });
  }
  return added;
}

async function getAllStages(client: APIGatewayClient, apiId: string): Promise<ApiGwRestStage[]> {
  const res = await client.send(new GetRestStagesCommand({ restApiId: apiId }));
  return res.item ?? [];
}

export interface ApiGatewayAuthorizerInput {
  apiId: string;
  declaredAuthorizerIds: string[];
  liveAuthorizers: { id: string; label?: string | undefined }[];
  bodyDefined?: boolean | undefined;
}

export function diffApiGatewayAuthorizers(input: ApiGatewayAuthorizerInput): AddedChild[] {
  const { apiId, declaredAuthorizerIds, liveAuthorizers, bodyDefined } = input;
  if (bodyDefined) return [];
  const declared = new Set(declaredAuthorizerIds);
  const added: AddedChild[] = [];
  for (const a of liveAuthorizers) {
    if (declared.has(a.id)) continue;
    added.push({
      resourceType: 'AWS::ApiGateway::Authorizer',
      identifier: `${apiId}|${a.id}`,
      label: a.label ?? a.id,
      live: { AuthorizerId: a.id, RestApiId: apiId },
    });
  }
  return added;
}

async function getAllAuthorizers(
  client: APIGatewayClient,
  apiId: string
): Promise<ApiGwAuthorizer[]> {
  const out: ApiGwAuthorizer[] = [];
  let position: string | undefined;
  do {
    const res = await client.send(
      new GetAuthorizersCommand({ restApiId: apiId, limit: 500, position })
    );
    out.push(...(res.items ?? []));
    position = res.position;
  } while (position);
  return out;
}

// AWS auto-creates `Empty` and `Error` models on every RestApi.
const BUILTIN_MODEL_NAMES = new Set(['Empty', 'Error']);

export interface ApiGatewayModelInput {
  apiId: string;
  declaredModelNames: string[];
  liveModels: { name: string; label?: string | undefined }[];
  bodyDefined?: boolean | undefined;
}

export function diffApiGatewayModels(input: ApiGatewayModelInput): AddedChild[] {
  const { apiId, declaredModelNames, liveModels, bodyDefined } = input;
  if (bodyDefined) return [];
  const declared = new Set(declaredModelNames);
  const added: AddedChild[] = [];
  for (const m of liveModels) {
    if (declared.has(m.name)) continue;
    if (BUILTIN_MODEL_NAMES.has(m.name)) continue;
    added.push({
      resourceType: 'AWS::ApiGateway::Model',
      identifier: `${apiId}|${m.name}`,
      label: m.label ?? m.name,
      live: { Name: m.name, RestApiId: apiId },
    });
  }
  return added;
}

async function getAllModels(client: APIGatewayClient, apiId: string): Promise<ApiGwModel[]> {
  const out: ApiGwModel[] = [];
  let position: string | undefined;
  do {
    const res = await client.send(new GetModelsCommand({ restApiId: apiId, limit: 500, position }));
    out.push(...(res.items ?? []));
    position = res.position;
  } while (position);
  return out;
}

export interface ApiGatewayRequestValidatorInput {
  apiId: string;
  declaredValidatorIds: string[];
  liveValidators: { id: string; label?: string | undefined }[];
  bodyDefined?: boolean | undefined;
}

export function diffApiGatewayRequestValidators(
  input: ApiGatewayRequestValidatorInput
): AddedChild[] {
  const { apiId, declaredValidatorIds, liveValidators, bodyDefined } = input;
  if (bodyDefined) return [];
  const declared = new Set(declaredValidatorIds);
  const added: AddedChild[] = [];
  for (const v of liveValidators) {
    if (declared.has(v.id)) continue;
    added.push({
      resourceType: 'AWS::ApiGateway::RequestValidator',
      identifier: `${apiId}|${v.id}`,
      label: v.label ?? v.id,
      live: { RequestValidatorId: v.id, RestApiId: apiId },
    });
  }
  return added;
}

async function getAllRequestValidators(
  client: APIGatewayClient,
  apiId: string
): Promise<ApiGwRequestValidator[]> {
  const out: ApiGwRequestValidator[] = [];
  let position: string | undefined;
  do {
    const res = await client.send(
      new GetRequestValidatorsCommand({ restApiId: apiId, limit: 500, position })
    );
    out.push(...(res.items ?? []));
    position = res.position;
  } while (position);
  return out;
}

// GatewayResponse CC Id is `RestApiId:ResponseType` (colon, not `|`); GetGatewayResponses also
// returns AWS defaults.

export interface ApiGatewayGatewayResponseInput {
  apiId: string;
  declaredResponseTypes: string[];
  liveResponseTypes: { type: string; label?: string | undefined }[];
  hasUnresolvedDeclaredResponseType?: boolean;
  bodyDefined?: boolean | undefined;
}

export function diffApiGatewayGatewayResponses(
  input: ApiGatewayGatewayResponseInput
): AddedChild[] {
  if (input.bodyDefined) return [];
  if (input.hasUnresolvedDeclaredResponseType) return [];
  const { apiId, declaredResponseTypes, liveResponseTypes } = input;
  const declared = new Set(declaredResponseTypes);
  const added: AddedChild[] = [];
  for (const r of liveResponseTypes) {
    if (declared.has(r.type)) continue;
    added.push({
      resourceType: 'AWS::ApiGateway::GatewayResponse',
      identifier: `${apiId}:${r.type}`,
      label: r.label ?? r.type,
      live: { ResponseType: r.type, RestApiId: apiId },
    });
  }
  return added;
}

async function getAllGatewayResponses(
  client: APIGatewayClient,
  apiId: string
): Promise<ApiGwGatewayResponse[]> {
  const out: ApiGwGatewayResponse[] = [];
  let position: string | undefined;
  do {
    const res = await client.send(
      new GetGatewayResponsesCommand({ restApiId: apiId, limit: 500, position })
    );
    for (const g of res.items ?? []) {
      if (g.defaultResponse === false && typeof g.responseType === 'string') out.push(g);
    }
    position = res.position;
  } while (position);
  return out;
}

// Body import and quick create (Target) materialize children that have no template resources.
export function isBodyDefinedHttpApi(declared: Record<string, unknown>): boolean {
  return declared.Body != null || declared.BodyS3Location != null;
}

export function isQuickCreateHttpApi(declared: Record<string, unknown>): boolean {
  return declared.Target != null;
}

export interface ApiGatewayV2ChildInput {
  apiId: string;
  declaredRouteIds: string[];
  declaredIntegrationIds: string[];
  liveRoutes: { id: string; key?: string | undefined }[];
  liveIntegrations: { id: string; label?: string | undefined }[];
  specMaterialized?: boolean | undefined;
  // Integrations stay unreconciled for Body/quick-create APIs: their identity cannot be derived
  // from the template.
  specRouteKeys?: Set<string> | null | undefined;
  quickCreate?: boolean | undefined;
}

export function deriveSpecHttpApiRouteKeys(body: unknown): Set<string> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return null;
  const rawPaths = (body as Record<string, unknown>).paths;
  if (typeof rawPaths !== 'object' || rawPaths === null || Array.isArray(rawPaths)) return null;
  const keys = new Set<string>();
  for (const [rawKey, ops] of Object.entries(rawPaths as Record<string, unknown>)) {
    if (rawKey === '$default') {
      keys.add('$default');
      continue;
    }
    const norm = normalizeApiPath(rawKey);
    if (typeof ops === 'object' && ops !== null && !Array.isArray(ops)) {
      for (const opKey of Object.keys(ops as Record<string, unknown>)) {
        const lower = opKey.toLowerCase();
        if (OPENAPI_HTTP_VERBS.has(lower)) {
          keys.add(`${lower.toUpperCase()} ${norm}`);
        } else if (lower === 'x-amazon-apigateway-any-method') {
          keys.add(`ANY ${norm}`);
        }
      }
    }
  }
  return keys;
}

export function diffApiGatewayV2Children(input: ApiGatewayV2ChildInput): AddedChild[] {
  const {
    apiId,
    declaredRouteIds,
    declaredIntegrationIds,
    liveRoutes,
    liveIntegrations,
    specMaterialized,
    specRouteKeys,
    quickCreate,
  } = input;
  if (specMaterialized) {
    if (!quickCreate && !specRouteKeys) return [];
    const added: AddedChild[] = [];
    for (const r of liveRoutes) {
      if (quickCreate) {
        if (r.key === '$default') continue;
      } else {
        const key = r.key != null ? normalizeV2RouteKey(r.key) : undefined;
        if (key != null && specRouteKeys?.has(key)) continue;
        if (key == null) continue;
      }
      added.push({
        resourceType: 'AWS::ApiGatewayV2::Route',
        identifier: `${apiId}|${r.id}`,
        label: r.key ?? r.id,
        live: { RouteId: r.id, RouteKey: r.key },
      });
    }
    return added;
  }
  const declaredRoutes = new Set(declaredRouteIds);
  const declaredIntegrations = new Set(declaredIntegrationIds);
  const added: AddedChild[] = [];
  for (const r of liveRoutes) {
    if (declaredRoutes.has(r.id)) continue;
    added.push({
      resourceType: 'AWS::ApiGatewayV2::Route',
      identifier: `${apiId}|${r.id}`,
      label: r.key ?? r.id,
      live: { RouteId: r.id, RouteKey: r.key },
    });
  }
  for (const i of liveIntegrations) {
    if (declaredIntegrations.has(i.id)) continue;
    added.push({
      resourceType: 'AWS::ApiGatewayV2::Integration',
      identifier: `${apiId}|${i.id}`,
      label: i.label ?? i.id,
      live: { IntegrationId: i.id },
    });
  }
  return added;
}

function normalizeV2RouteKey(key: string): string {
  if (key === '$default') return '$default';
  const sp = key.indexOf(' ');
  if (sp < 0) return key;
  const verb = key.slice(0, sp).toUpperCase();
  const path = normalizeApiPath(key.slice(sp + 1).trim());
  return `${verb} ${path}`;
}

function integrationLabel(i: ApiGwV2Integration): string | undefined {
  if (!i.IntegrationType) return undefined;
  return i.IntegrationUri ? `${i.IntegrationType} ${i.IntegrationUri}` : i.IntegrationType;
}

async function pageRoutes(client: ApiGatewayV2Client, apiId: string): Promise<ApiGwV2Route[]> {
  const out: ApiGwV2Route[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new GetRoutesCommand({ ApiId: apiId, NextToken: next }));
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageIntegrations(
  client: ApiGatewayV2Client,
  apiId: string
): Promise<ApiGwV2Integration[]> {
  const out: ApiGwV2Integration[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new GetIntegrationsCommand({ ApiId: apiId, NextToken: next }));
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

// CC identifier order is AuthorizerId|ApiId.
export function diffApiGatewayV2Authorizers(input: {
  apiId: string;
  declaredAuthorizerIds: string[];
  liveAuthorizers: { id: string; label?: string | undefined }[];
  bodyDefined?: boolean | undefined;
}): AddedChild[] {
  const { apiId, declaredAuthorizerIds, liveAuthorizers, bodyDefined } = input;
  if (bodyDefined) return [];
  const declared = new Set(declaredAuthorizerIds);
  const added: AddedChild[] = [];
  for (const a of liveAuthorizers) {
    if (declared.has(a.id)) continue;
    added.push({
      resourceType: 'AWS::ApiGatewayV2::Authorizer',
      identifier: `${a.id}|${apiId}`,
      label: a.label ?? a.id,
      live: { AuthorizerId: a.id, ApiId: apiId },
    });
  }
  return added;
}

async function pageV2Authorizers(
  client: ApiGatewayV2Client,
  apiId: string
): Promise<ApiGwV2Authorizer[]> {
  const out: ApiGwV2Authorizer[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new GetV2AuthorizersCommand({ ApiId: apiId, NextToken: next }));
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export function diffApiGatewayV2Stages(input: {
  apiId: string;
  declaredStageNames: string[];
  liveStages: { name: string; label?: string | undefined }[];
  quickCreate?: boolean | undefined;
  unresolvedDeploymentStage?: boolean | undefined;
}): AddedChild[] {
  const { apiId, declaredStageNames, liveStages, quickCreate } = input;
  if (input.unresolvedDeploymentStage) return [];
  const declared = new Set(declaredStageNames);
  const added: AddedChild[] = [];
  for (const s of liveStages) {
    if (declared.has(s.name)) continue;
    if (quickCreate && s.name === '$default') continue;
    added.push({
      resourceType: 'AWS::ApiGatewayV2::Stage',
      identifier: `${apiId}|${s.name}`,
      label: s.label ?? s.name,
      live: { StageName: s.name, ApiId: apiId },
    });
  }
  return added;
}

async function pageV2Stages(client: ApiGatewayV2Client, apiId: string): Promise<ApiGwV2Stage[]> {
  const out: ApiGwV2Stage[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new GetStagesCommand({ ApiId: apiId, NextToken: next }));
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function enumerateHttpApiChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const apiId = parent.physicalId;
  if (!apiId) return [];

  const bodyDefined = isBodyDefinedHttpApi(parent.declared);
  const quickCreate = isQuickCreateHttpApi(parent.declared);
  const specMaterialized = bodyDefined || quickCreate;
  const specRouteKeys = bodyDefined ? deriveSpecHttpApiRouteKeys(parent.declared.Body) : null;
  const skipRoutesSweep = bodyDefined && !quickCreate && !specRouteKeys;

  const declaredRouteIds: string[] = [];
  const declaredIntegrationIds: string[] = [];
  const declaredAuthorizerIds: string[] = [];
  const declaredStageNames: string[] = [];
  let deploymentStageUnresolved = false;
  for (const r of desired.resources) {
    if (!parentRefMatches(r.declared.ApiId, apiId)) continue;
    if (r.resourceType === 'AWS::ApiGatewayV2::Route' && r.physicalId) {
      declaredRouteIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::ApiGatewayV2::Integration' && r.physicalId) {
      declaredIntegrationIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::ApiGatewayV2::Authorizer' && r.physicalId) {
      declaredAuthorizerIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::ApiGatewayV2::Stage') {
      const name = r.physicalId ?? (r.declared.StageName as string | undefined);
      if (name) declaredStageNames.push(name);
    } else if (r.resourceType === 'AWS::ApiGatewayV2::Deployment') {
      if (r.declared.StageName === UNRESOLVED || hasUnresolved(r.declared.StageName)) {
        deploymentStageUnresolved = true;
      } else if (typeof r.declared.StageName === 'string') {
        declaredStageNames.push(r.declared.StageName);
      }
    }
  }

  const client = new ApiGatewayV2Client({ region, ...READ_RETRY });
  const [routes, integrations, authorizers, stages] = await Promise.all([
    skipRoutesSweep ? Promise.resolve([]) : pageRoutes(client, apiId),
    pageIntegrations(client, apiId),
    pageV2Authorizers(client, apiId),
    pageV2Stages(client, apiId),
  ]);
  const liveRoutes = routes
    .filter((r): r is ApiGwV2Route & { RouteId: string } => typeof r.RouteId === 'string')
    .map((r) => ({ id: r.RouteId, key: r.RouteKey }));
  const liveIntegrations = integrations
    .filter(
      (i): i is ApiGwV2Integration & { IntegrationId: string } =>
        typeof i.IntegrationId === 'string'
    )
    .map((i) => ({ id: i.IntegrationId, label: integrationLabel(i) }));
  const liveAuthorizers = authorizers
    .filter(
      (a): a is ApiGwV2Authorizer & { AuthorizerId: string } => typeof a.AuthorizerId === 'string'
    )
    .map((a) => ({ id: a.AuthorizerId, label: a.Name ?? a.AuthorizerId }));
  const liveStages = stages
    .filter((s): s is ApiGwV2Stage & { StageName: string } => typeof s.StageName === 'string')
    .map((s) => ({ name: s.StageName }));

  const added = diffApiGatewayV2Children({
    apiId,
    declaredRouteIds,
    declaredIntegrationIds,
    liveRoutes,
    liveIntegrations,
    specMaterialized,
    specRouteKeys,
    quickCreate,
  });
  const authorizerAdded = diffApiGatewayV2Authorizers({
    apiId,
    declaredAuthorizerIds,
    liveAuthorizers,
    bodyDefined,
  });
  const stageAdded = diffApiGatewayV2Stages({
    apiId,
    declaredStageNames,
    liveStages,
    quickCreate,
    unresolvedDeploymentStage: deploymentStageUnresolved,
  });
  return added.concat(authorizerAdded, stageAdded);
}

// AWS Chatbot auto-subscribes this endpoint to every topic its channel configs use.
const CHATBOT_SUBSCRIPTION_ENDPOINT = 'https://global.sns-api.chatbot.amazonaws.com';

export interface SnsTopicChildInput {
  declaredSubscriptionArns: string[];
  declaredInlineSubscriptions?: {
    protocol?: string | undefined;
    endpoint?: string | undefined;
    endpointUnresolved?: boolean | undefined;
  }[];
  liveSubscriptions: {
    arn: string;
    label?: string | undefined;
    protocol?: string | undefined;
    endpoint?: string | undefined;
    owner?: string | undefined;
  }[];
}

export function diffSnsTopicChildren(input: SnsTopicChildInput): AddedChild[] {
  const declared = new Set(input.declaredSubscriptionArns);
  const inline = input.declaredInlineSubscriptions ?? [];
  const matchesInline = (s: SnsTopicChildInput['liveSubscriptions'][number]): boolean =>
    inline.some(
      (d) =>
        (d.protocol === undefined ||
          d.protocol.toLowerCase() === (s.protocol ?? '').toLowerCase()) &&
        (d.endpointUnresolved || d.endpoint === s.endpoint)
    );
  const added: AddedChild[] = [];
  for (const s of input.liveSubscriptions) {
    if (declared.has(s.arn)) continue;
    if (matchesInline(s)) continue;
    if (s.endpoint === CHATBOT_SUBSCRIPTION_ENDPOINT) continue;
    added.push({
      resourceType: 'AWS::SNS::Subscription',
      identifier: s.arn,
      label: s.label ?? s.arn,
      live: { SubscriptionArn: s.arn },
      ownerAccountId: s.owner,
      scopeArns: s.endpoint?.startsWith('arn:') ? [s.endpoint] : undefined,
    });
  }
  return added;
}

async function pageSubscriptions(client: SNSClient, topicArn: string): Promise<SnsSubscription[]> {
  const out: SnsSubscription[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListSubscriptionsByTopicCommand({ TopicArn: topicArn, NextToken: next })
    );
    out.push(...(res.Subscriptions ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export async function enumerateSnsTopicChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const topicArn = parent.physicalId;
  if (!topicArn) return [];

  const declaredSubscriptionArns: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::SNS::Subscription' &&
      parentRefMatches(r.declared.TopicArn, topicArn) &&
      r.physicalId
    ) {
      declaredSubscriptionArns.push(r.physicalId);
    }
  }

  const declaredInlineSubscriptions: {
    protocol?: string | undefined;
    endpoint?: string | undefined;
    endpointUnresolved?: boolean | undefined;
  }[] = [];
  const inlineDecl = parent.declared?.Subscription;
  if (Array.isArray(inlineDecl)) {
    for (const e of inlineDecl) {
      if (!e || typeof e !== 'object') continue;
      const { Protocol, Endpoint } = e as { Protocol?: unknown; Endpoint?: unknown };
      declaredInlineSubscriptions.push({
        protocol: typeof Protocol === 'string' ? Protocol : undefined,
        endpoint: typeof Endpoint === 'string' ? Endpoint : undefined,
        endpointUnresolved: Endpoint !== undefined && hasUnresolved(Endpoint),
      });
    }
  }

  let hasDeclaredPolicy = false;
  for (const r of desired.resources) {
    if (r.resourceType === 'AWS::SNS::TopicInlinePolicy') {
      const t = r.declared.TopicArn;
      if (t === topicArn || (t !== undefined && hasUnresolved(t))) hasDeclaredPolicy = true;
      continue;
    }
    if (r.resourceType !== 'AWS::SNS::TopicPolicy') continue;
    const topics = r.declared.Topics;
    if (Array.isArray(topics)) {
      if (topics.some((t) => t === topicArn)) hasDeclaredPolicy = true;
      else if (topics.some((t) => hasUnresolved(t))) hasDeclaredPolicy = true;
    } else if (topics !== undefined && hasUnresolved(topics)) {
      hasDeclaredPolicy = true;
    }
  }

  const client = new SNSClient({ region, ...READ_RETRY });
  const subs = await pageSubscriptions(client, topicArn);
  const liveSubscriptions = subs
    // Unconfirmed or deleted subscriptions report `PendingConfirmation` / `Deleted` instead of an
    // ARN.
    .filter(
      (s): s is SnsSubscription & { SubscriptionArn: string } =>
        typeof s.SubscriptionArn === 'string' && s.SubscriptionArn.startsWith('arn:')
    )
    .map((s) => ({
      arn: s.SubscriptionArn,
      label: s.Protocol ? `${s.Protocol} ${s.Endpoint ?? ''}`.trim() : s.SubscriptionArn,
      protocol: s.Protocol,
      endpoint: s.Endpoint,
      owner: s.Owner,
    }));

  const livePolicy = await readSnsTopicPolicyDocument(client, topicArn);

  return diffSnsTopicChildren({
    declaredSubscriptionArns,
    declaredInlineSubscriptions,
    liveSubscriptions,
  }).concat(diffSnsTopicPolicy({ topicArn, hasDeclaredPolicy, livePolicy }));
}

// Every SNS topic has this default policy, so only a policy differing from it is drift.
const SNS_DEFAULT_POLICY_ACTIONS = [
  'SNS:GetTopicAttributes',
  'SNS:SetTopicAttributes',
  'SNS:AddPermission',
  'SNS:RemovePermission',
  'SNS:DeleteTopic',
  'SNS:Subscribe',
  'SNS:ListSubscriptionsByTopic',
  'SNS:Publish',
];

function accountFromTopicArn(topicArn: string): string | undefined {
  const seg = topicArn.split(':');
  return seg.length >= 6 && seg[4] ? seg[4] : undefined;
}

export function isDefaultSnsTopicPolicy(
  policy: Record<string, unknown> | undefined,
  topicArn: string
): boolean {
  if (!policy) return false;
  const account = accountFromTopicArn(topicArn);
  if (!account) return false;
  const rawStmts = policy.Statement;
  const stmts = Array.isArray(rawStmts) ? rawStmts : rawStmts !== undefined ? [rawStmts] : [];
  if (stmts.length !== 1) return false;
  const s = stmts[0];
  if (typeof s !== 'object' || s === null || Array.isArray(s)) return false;
  const st = s as Record<string, unknown>;
  if (st.Effect !== 'Allow') return false;
  const principal = st.Principal;
  if (typeof principal !== 'object' || principal === null || Array.isArray(principal)) return false;
  if ((principal as Record<string, unknown>).AWS !== '*') return false;
  const actions = Array.isArray(st.Action) ? st.Action : st.Action !== undefined ? [st.Action] : [];
  if (actions.length !== SNS_DEFAULT_POLICY_ACTIONS.length) return false;
  const wantActions = new Set(SNS_DEFAULT_POLICY_ACTIONS);
  if (!actions.every((a) => typeof a === 'string' && wantActions.has(a))) return false;
  const resources = Array.isArray(st.Resource)
    ? st.Resource
    : st.Resource !== undefined
      ? [st.Resource]
      : [];
  if (resources.length !== 1 || resources[0] !== topicArn) return false;
  const cond = st.Condition;
  if (typeof cond !== 'object' || cond === null || Array.isArray(cond)) return false;
  const strEq = (cond as Record<string, unknown>).StringEquals;
  if (typeof strEq !== 'object' || strEq === null || Array.isArray(strEq)) return false;
  const condKeys = Object.keys(strEq as Record<string, unknown>);
  if (condKeys.length !== 1) return false;
  if ((strEq as Record<string, unknown>)['AWS:SourceOwner'] !== account) return false;
  return true;
}

export function diffSnsTopicPolicy(input: {
  topicArn: string;
  hasDeclaredPolicy: boolean;
  livePolicy: Record<string, unknown> | undefined;
}): AddedChild[] {
  if (input.hasDeclaredPolicy) return [];
  if (!input.livePolicy) return [];
  if (isDefaultSnsTopicPolicy(input.livePolicy, input.topicArn)) return [];
  return [
    {
      resourceType: 'AWS::SNS::TopicPolicy',
      identifier: input.topicArn,
      siblingLookupId: input.topicArn,
      label: `topic policy ${input.topicArn}`,
      live: { Topics: [input.topicArn], PolicyDocument: input.livePolicy },
    },
  ];
}

async function readSnsTopicPolicyDocument(
  client: SNSClient,
  topicArn: string
): Promise<Record<string, unknown> | undefined> {
  const res = await client.send(new GetTopicAttributesCommand({ TopicArn: topicArn }));
  const policyJson = res.Attributes?.Policy;
  if (!policyJson) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(policyJson);
  } catch {
    return undefined;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

export interface LambdaFunctionChildInput {
  declaredMappingIds: string[];
  liveMappings: { id: string; label?: string | undefined }[];
}

export function diffLambdaFunctionChildren(input: LambdaFunctionChildInput): AddedChild[] {
  const declared = new Set(input.declaredMappingIds);
  const added: AddedChild[] = [];
  for (const m of input.liveMappings) {
    if (declared.has(m.id)) continue;
    added.push({
      resourceType: 'AWS::Lambda::EventSourceMapping',
      identifier: m.id,
      label: m.label ?? m.id,
      live: { Id: m.id },
    });
  }
  return added;
}

async function pageEventSourceMappings(
  client: LambdaClient,
  functionName: string
): Promise<EventSourceMappingConfiguration[]> {
  const out: EventSourceMappingConfiguration[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new ListEventSourceMappingsCommand({ FunctionName: functionName, Marker: marker })
    );
    out.push(...(res.EventSourceMappings ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

export function diffLambdaFunctionUrls(input: {
  declaredUrlArns: string[];
  liveUrls: { arn: string; label?: string | undefined }[];
}): AddedChild[] {
  const declared = new Set(input.declaredUrlArns);
  const added: AddedChild[] = [];
  for (const u of input.liveUrls) {
    if (declared.has(u.arn)) continue;
    added.push({
      resourceType: 'AWS::Lambda::Url',
      identifier: u.arn,
      label: u.label ?? u.arn,
      live: { FunctionArn: u.arn },
    });
  }
  return added;
}

async function pageFunctionUrlConfigs(
  client: LambdaClient,
  functionName: string
): Promise<FunctionUrlConfig[]> {
  const out: FunctionUrlConfig[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new ListFunctionUrlConfigsCommand({ FunctionName: functionName, Marker: marker })
    );
    out.push(...(res.FunctionUrlConfigs ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

export function diffLambdaFunctionAliases(input: {
  declaredAliasArns: string[];
  liveAliases: { arn: string; label?: string | undefined }[];
}): AddedChild[] {
  const declared = new Set(input.declaredAliasArns);
  const added: AddedChild[] = [];
  for (const a of input.liveAliases) {
    if (declared.has(a.arn)) continue;
    added.push({
      resourceType: 'AWS::Lambda::Alias',
      identifier: a.arn,
      label: a.label ?? a.arn,
      live: { AliasArn: a.arn },
    });
  }
  return added;
}

async function pageLambdaAliases(
  client: LambdaClient,
  functionName: string
): Promise<LambdaAliasConfiguration[]> {
  const out: LambdaAliasConfiguration[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new ListLambdaAliasesCommand({ FunctionName: functionName, Marker: marker })
    );
    out.push(...(res.Aliases ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

export function diffLambdaFunctionVersions(input: {
  declaredVersionArns: string[];
  liveVersions: { arn: string; label?: string | undefined }[];
}): AddedChild[] {
  const declared = new Set(input.declaredVersionArns);
  const added: AddedChild[] = [];
  for (const v of input.liveVersions) {
    if (declared.has(v.arn)) continue;
    added.push({
      resourceType: 'AWS::Lambda::Version',
      identifier: v.arn,
      label: v.label ?? v.arn,
      live: { FunctionArn: v.arn },
    });
  }
  return added;
}

async function pageLambdaVersions(
  client: LambdaClient,
  functionName: string
): Promise<LambdaVersionConfiguration[]> {
  const out: LambdaVersionConfiguration[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new ListVersionsByFunctionCommand({ FunctionName: functionName, Marker: marker })
    );
    out.push(...(res.Versions ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

function normalizeStatementPrincipal(p: unknown): unknown {
  if (p && typeof p === 'object') {
    const o = p as Record<string, unknown>;
    if (typeof o.Service === 'string') return o.Service;
    if (typeof o.AWS === 'string') return o.AWS;
  }
  return p;
}

function projectLambdaStatement(stmt: Record<string, unknown>): Record<string, unknown> {
  const cond = stmt.Condition as
    | { ArnLike?: Record<string, unknown>; StringEquals?: Record<string, unknown> }
    | undefined;
  const sourceArn = cond?.ArnLike?.['AWS:SourceArn'];
  const sourceAccount = cond?.StringEquals?.['AWS:SourceAccount'];
  const principalOrgId = cond?.StringEquals?.['aws:PrincipalOrgID'];
  const functionUrlAuthType = cond?.StringEquals?.['lambda:FunctionUrlAuthType'];
  return {
    ...(stmt.Sid !== undefined && { Id: stmt.Sid }),
    ...(stmt.Action !== undefined && { Action: stmt.Action }),
    ...(stmt.Principal !== undefined && {
      Principal: normalizeStatementPrincipal(stmt.Principal),
    }),
    ...(sourceArn !== undefined && { SourceArn: sourceArn }),
    ...(sourceAccount !== undefined && { SourceAccount: sourceAccount }),
    ...(principalOrgId !== undefined && { PrincipalOrgID: principalOrgId }),
    ...(functionUrlAuthType !== undefined && { FunctionUrlAuthType: functionUrlAuthType }),
  };
}

export interface LambdaResourcePolicyInput {
  functionName: string;
  declaredPermissionSids: string[];
  liveStatements: Record<string, unknown>[];
}

export function diffLambdaResourcePolicy(input: LambdaResourcePolicyInput): AddedChild[] {
  const declared = new Set(input.declaredPermissionSids);
  const added: AddedChild[] = [];
  for (const stmt of input.liveStatements) {
    const sid = typeof stmt.Sid === 'string' && stmt.Sid !== '' ? stmt.Sid : undefined;
    // Sid-less statements cannot be matched or deleted; add-permission always requires a Sid.
    if (!sid) continue;
    if (declared.has(sid)) continue;
    added.push({
      resourceType: 'AWS::Lambda::Permission',
      identifier: `${input.functionName}|${sid}`,
      siblingLookupId: sid,
      label: `permission ${sid}`,
      live: projectLambdaStatement(stmt),
    });
  }
  return added;
}

async function readLambdaResourcePolicyStatements(
  client: LambdaClient,
  functionName: string
): Promise<Record<string, unknown>[]> {
  let policyJson: string | undefined;
  try {
    const res = await client.send(new LambdaGetPolicyCommand({ FunctionName: functionName }));
    policyJson = res?.Policy;
  } catch (e) {
    if ((e as { name?: string }).name === 'ResourceNotFoundException') return [];
    throw e;
  }
  if (!policyJson) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(policyJson);
  } catch {
    return [];
  }
  const stmts = (parsed as { Statement?: unknown })?.Statement;
  if (!Array.isArray(stmts)) return [];
  return stmts.filter(
    (s): s is Record<string, unknown> => typeof s === 'object' && s !== null && !Array.isArray(s)
  );
}

export async function enumerateLambdaFunctionChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const functionName = parent.physicalId;
  if (!functionName) return [];

  const fnArnRaw = desired.ctx.liveAttrs[parent.logicalId]?.Arn;
  const fnArn = typeof fnArnRaw === 'string' ? fnArnRaw : undefined;
  const declaredMappingIds: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Lambda::EventSourceMapping' || !r.physicalId) continue;
    const fn = r.declared.FunctionName;
    if (lambdaFunctionRefMatches(fn, functionName, fnArn)) {
      declaredMappingIds.push(r.physicalId);
    }
  }

  const declaredUrlArns: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Lambda::Url') continue;
    const target = r.declared.TargetFunctionArn;
    const targetsThis = lambdaFunctionRefMatches(target, functionName, fnArn);
    if (targetsThis) {
      if (fnArn !== undefined) declaredUrlArns.push(fnArn);
      if (r.physicalId) declaredUrlArns.push(r.physicalId);
    } else if (r.physicalId) {
      declaredUrlArns.push(r.physicalId);
    }
  }

  const declaredAliasArns: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Lambda::Alias' || !r.physicalId) continue;
    if (lambdaFunctionRefMatches(r.declared.FunctionName, functionName, fnArn)) {
      declaredAliasArns.push(r.physicalId);
    }
  }

  const declaredVersionArns: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Lambda::Version' || !r.physicalId) continue;
    if (lambdaFunctionRefMatches(r.declared.FunctionName, functionName, fnArn)) {
      declaredVersionArns.push(r.physicalId);
    }
  }

  const client = new LambdaClient({ region, ...READ_RETRY });
  const mappings = await pageEventSourceMappings(client, functionName);
  const liveMappings = mappings
    .filter(
      (m): m is EventSourceMappingConfiguration & { UUID: string } => typeof m.UUID === 'string'
    )
    .map((m) => ({ id: m.UUID, label: m.EventSourceArn ?? m.UUID }));

  const esmAdded = diffLambdaFunctionChildren({ declaredMappingIds, liveMappings });

  const urlConfigs = await pageFunctionUrlConfigs(client, functionName);
  const liveUrls = urlConfigs
    .filter(
      (u): u is FunctionUrlConfig & { FunctionArn: string } => typeof u.FunctionArn === 'string'
    )
    .map((u) => ({
      arn: u.FunctionArn,
      label: u.AuthType ? `${u.AuthType} ${u.FunctionArn}` : u.FunctionArn,
    }));

  const urlAdded = diffLambdaFunctionUrls({ declaredUrlArns, liveUrls });

  const aliases = await pageLambdaAliases(client, functionName);
  const liveAliases = aliases
    .filter(
      (a): a is LambdaAliasConfiguration & { AliasArn: string } => typeof a.AliasArn === 'string'
    )
    .map((a) => ({ arn: a.AliasArn, label: a.Name ? `${a.Name} ${a.AliasArn}` : a.AliasArn }));

  const aliasAdded = diffLambdaFunctionAliases({ declaredAliasArns, liveAliases });

  const versions = await pageLambdaVersions(client, functionName);
  const liveVersions = versions
    .filter(
      (v): v is LambdaVersionConfiguration & { FunctionArn: string } =>
        typeof v.FunctionArn === 'string' && v.Version !== '$LATEST'
    )
    .map((v) => ({
      arn: v.FunctionArn,
      label: v.Version ? `v${v.Version}` : v.FunctionArn,
    }));

  const versionAdded = diffLambdaFunctionVersions({ declaredVersionArns, liveVersions });

  const declaredPermissionSids: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Lambda::Permission' || !r.physicalId) continue;
    if (lambdaFunctionRefMatches(r.declared.FunctionName, functionName, fnArn)) {
      declaredPermissionSids.push(r.physicalId);
    }
  }

  const liveStatements = await readLambdaResourcePolicyStatements(client, functionName);
  const policyAdded = diffLambdaResourcePolicy({
    functionName,
    declaredPermissionSids,
    liveStatements,
  });

  return [...esmAdded, ...urlAdded, ...aliasAdded, ...versionAdded, ...policyAdded];
}

export interface S3BucketPolicyInput {
  bucketName: string;
  hasDeclaredPolicy: boolean;
  livePolicy: Record<string, unknown> | undefined;
}

export function diffS3BucketPolicy(input: S3BucketPolicyInput): AddedChild[] {
  if (input.hasDeclaredPolicy) return [];
  if (!input.livePolicy) return [];
  return [
    {
      resourceType: 'AWS::S3::BucketPolicy',
      identifier: input.bucketName,
      siblingLookupId: input.bucketName,
      label: `bucket policy ${input.bucketName}`,
      live: { Bucket: input.bucketName, PolicyDocument: input.livePolicy },
    },
  ];
}

async function readS3BucketPolicyDocument(
  client: S3Client,
  bucket: string
): Promise<Record<string, unknown> | undefined> {
  let policyJson: string | undefined;
  try {
    const res = await client.send(new GetBucketPolicyCommand({ Bucket: bucket }));
    policyJson = res?.Policy;
  } catch (e) {
    if ((e as { name?: string }).name === 'NoSuchBucketPolicy') return undefined;
    throw e;
  }
  if (!policyJson) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(policyJson);
  } catch {
    return undefined;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

export async function enumerateS3BucketChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const bucketName = parent.physicalId;
  if (!bucketName) return [];

  let hasDeclaredPolicy = false;
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::S3::BucketPolicy') continue;
    const b = r.declared.Bucket;
    if (typeof b === 'string') {
      if (b === bucketName) hasDeclaredPolicy = true;
    } else if (b !== undefined && hasUnresolved(b)) {
      hasDeclaredPolicy = true;
    }
  }

  const client = new S3Client({ region, ...READ_RETRY });
  const livePolicy = await readS3BucketPolicyDocument(client, bucketName);
  return diffS3BucketPolicy({ bucketName, hasDeclaredPolicy, livePolicy });
}

// CC cannot read an out-of-band QueuePolicy (generated Id): identity is the queue URL and revert
// uses the SDK deleter.

export interface SqsQueuePolicyInput {
  queueUrl: string;
  hasDeclaredPolicy: boolean;
  livePolicy: Record<string, unknown> | undefined;
}

export function diffSqsQueuePolicy(input: SqsQueuePolicyInput): AddedChild[] {
  if (input.hasDeclaredPolicy) return [];
  if (!input.livePolicy) return [];
  return [
    {
      resourceType: 'AWS::SQS::QueuePolicy',
      identifier: input.queueUrl,
      siblingLookupId: input.queueUrl,
      label: `queue policy ${input.queueUrl}`,
      live: { Queues: [input.queueUrl], PolicyDocument: input.livePolicy },
    },
  ];
}

async function readSqsQueuePolicyDocument(
  client: SQSClient,
  queueUrl: string
): Promise<Record<string, unknown> | undefined> {
  const res = await client.send(
    new GetQueueAttributesCommand({ QueueUrl: queueUrl, AttributeNames: ['Policy'] })
  );
  const policyJson = res.Attributes?.Policy;
  if (!policyJson) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(policyJson);
  } catch {
    return undefined;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

export async function enumerateSqsQueueChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const queueUrl = parent.physicalId;
  if (!queueUrl) return [];

  let hasDeclaredPolicy = false;
  for (const r of desired.resources) {
    if (r.resourceType === 'AWS::SQS::QueueInlinePolicy') {
      const q = r.declared.Queue;
      if (q === queueUrl || (q !== undefined && hasUnresolved(q))) hasDeclaredPolicy = true;
      continue;
    }
    if (r.resourceType !== 'AWS::SQS::QueuePolicy') continue;
    const queues = r.declared.Queues;
    if (Array.isArray(queues)) {
      if (queues.some((q) => q === queueUrl)) hasDeclaredPolicy = true;
      else if (queues.some((q) => hasUnresolved(q))) hasDeclaredPolicy = true;
    } else if (queues !== undefined && hasUnresolved(queues)) {
      hasDeclaredPolicy = true;
    }
  }

  const client = new SQSClient({ region, ...READ_RETRY });
  const livePolicy = await readSqsQueuePolicyDocument(client, queueUrl);
  return diffSqsQueuePolicy({ queueUrl, hasDeclaredPolicy, livePolicy });
}

export interface SecretsManagerResourcePolicyInput {
  secretId: string;
  hasDeclaredPolicy: boolean;
  livePolicy: Record<string, unknown> | undefined;
}

export function diffSecretsManagerResourcePolicy(
  input: SecretsManagerResourcePolicyInput
): AddedChild[] {
  if (input.hasDeclaredPolicy) return [];
  if (!input.livePolicy) return [];
  return [
    {
      resourceType: 'AWS::SecretsManager::ResourcePolicy',
      identifier: input.secretId,
      siblingLookupId: input.secretId,
      label: `secret resource policy ${input.secretId}`,
      live: { SecretId: input.secretId, ResourcePolicy: input.livePolicy },
    },
  ];
}

async function readSecretsManagerResourcePolicyDocument(
  client: SecretsManagerClient,
  secretId: string
): Promise<Record<string, unknown> | undefined> {
  const res = await client.send(new SecretsGetResourcePolicyCommand({ SecretId: secretId }));
  const policyJson = res.ResourcePolicy;
  if (!policyJson) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(policyJson);
  } catch {
    return undefined;
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : undefined;
}

export async function enumerateSecretsManagerSecretChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const secretId = parent.physicalId;
  if (!secretId) return [];

  let hasDeclaredPolicy = false;
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::SecretsManager::ResourcePolicy') continue;
    const sid = r.declared.SecretId;
    if (typeof sid === 'string') {
      if (sid === secretId) hasDeclaredPolicy = true;
    } else if (sid !== undefined && hasUnresolved(sid)) {
      hasDeclaredPolicy = true;
    }
  }

  const client = new SecretsManagerClient({ region, ...READ_RETRY });
  const livePolicy = await readSecretsManagerResourcePolicyDocument(client, secretId);
  return diffSecretsManagerResourcePolicy({ secretId, hasDeclaredPolicy, livePolicy });
}

export interface EventBusChildInput {
  busName: string;
  isDefaultBus: boolean;
  declaredRuleNames: string[];
  liveRules: { name: string; arn: string; label?: string | undefined }[];
}

export function diffEventBusChildren(input: EventBusChildInput): AddedChild[] {
  const declared = new Set(input.declaredRuleNames);
  const added: AddedChild[] = [];
  for (const r of input.liveRules) {
    if (declared.has(r.name)) continue;
    const siblingLookupId = input.isDefaultBus ? r.name : `${input.busName}|${r.name}`;
    added.push({
      resourceType: 'AWS::Events::Rule',
      identifier: r.arn,
      label: r.label ?? r.name,
      live: { Name: r.name, Arn: r.arn },
      siblingLookupId,
    });
  }
  return added;
}

async function pageRules(client: EventBridgeClient, busName: string): Promise<EventBridgeRule[]> {
  const out: EventBridgeRule[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListRulesCommand({ EventBusName: busName, NextToken: next }));
    out.push(...(res.Rules ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function enumerateEventBusChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const busName = parent.physicalId;
  if (!busName) return [];
  const busArnRaw = desired.ctx.liveAttrs[parent.logicalId]?.Arn;
  const busArn = typeof busArnRaw === 'string' ? busArnRaw : undefined;

  const declaredRuleNames: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::Events::Rule') continue;
    const bus = r.declared.EventBusName;
    if (!parentRefMatches(bus, busName, busArn)) continue;
    const raw = r.physicalId ?? (typeof r.declared.Name === 'string' ? r.declared.Name : undefined);
    if (raw) declaredRuleNames.push(raw.includes('|') ? raw.slice(raw.lastIndexOf('|') + 1) : raw);
  }

  const client = new EventBridgeClient({ region, ...READ_RETRY });
  const rules = await pageRules(client, busName);
  const liveRules = rules
    .filter(
      (r): r is EventBridgeRule & { Name: string; Arn: string } =>
        typeof r.Name === 'string' && typeof r.Arn === 'string' && !r.ManagedBy
    )
    .map((r) => ({ name: r.Name, arn: r.Arn, label: r.Name }));

  // CFn physical id is `<busName>|<ruleName>` on a custom bus, bare `<ruleName>` on the default
  // bus.
  const isDefaultBus = busName === 'default';

  return diffEventBusChildren({ busName, isDefaultBus, declaredRuleNames, liveRules });
}

// OpenSearch auto-creates these clients; names are user-settable, so skip only when a domain
// targets this pool.
const OPENSEARCH_SERVICE_CLIENT_PREFIXES = ['AWSElasticsearch-', 'AmazonOpenSearchService-'];

function isOpenSearchServiceClient(name: string | undefined): boolean {
  if (name === undefined) return false;
  return OPENSEARCH_SERVICE_CLIENT_PREFIXES.some((p) => name.startsWith(p));
}

export interface UserPoolChildInput {
  userPoolId: string;
  declaredClientIds: string[];
  liveClients: { id: string; name?: string | undefined; label?: string | undefined }[];
  openSearchCorroborated?: boolean;
}

export function diffUserPoolChildren(input: UserPoolChildInput): AddedChild[] {
  const { userPoolId, declaredClientIds, liveClients, openSearchCorroborated = true } = input;
  const declared = new Set(declaredClientIds);
  const added: AddedChild[] = [];
  for (const c of liveClients) {
    if (declared.has(c.id)) continue;
    if (openSearchCorroborated && isOpenSearchServiceClient(c.name ?? c.label)) continue;
    added.push({
      resourceType: 'AWS::Cognito::UserPoolClient',
      identifier: `${userPoolId}|${c.id}`,
      label: c.label ?? c.id,
      live: { ClientId: c.id },
    });
  }
  return added;
}

async function pageUserPoolClients(
  client: CognitoIdentityProviderClient,
  userPoolId: string
): Promise<UserPoolClientDescription[]> {
  const out: UserPoolClientDescription[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListUserPoolClientsCommand({ UserPoolId: userPoolId, NextToken: next, MaxResults: 60 })
    );
    out.push(...(res.UserPoolClients ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export interface UserPoolGroupInput {
  userPoolId: string;
  declaredGroupNames: string[];
  // Cognito auto-creates `<userPoolId>_<ProviderName>` groups on federated sign-in.
  declaredProviderNames: string[];
  // The auto-created group has no RoleArn; a same-named group with one is a privilege-escalation
  // risk and must be reported.
  liveGroups: {
    name: string;
    label?: string | undefined;
    roleArn?: string | undefined;
  }[];
}

export function diffUserPoolGroups(input: UserPoolGroupInput): AddedChild[] {
  const { userPoolId, declaredGroupNames, declaredProviderNames, liveGroups } = input;
  const declared = new Set(declaredGroupNames);
  const autoGroupNames = new Set<string>();
  for (const p of declaredProviderNames) {
    if (typeof p === 'string' && p.length > 0) autoGroupNames.add(`${userPoolId}_${p}`);
  }
  const added: AddedChild[] = [];
  for (const g of liveGroups) {
    if (declared.has(g.name)) continue;
    if (autoGroupNames.has(g.name) && g.roleArn === undefined) continue;
    added.push({
      resourceType: 'AWS::Cognito::UserPoolGroup',
      identifier: `${userPoolId}|${g.name}`,
      label: g.label ?? g.name,
      live: {
        GroupName: g.name,
        UserPoolId: userPoolId,
        ...(g.roleArn !== undefined ? { RoleArn: g.roleArn } : {}),
      },
    });
  }
  return added;
}

async function pageUserPoolGroups(
  client: CognitoIdentityProviderClient,
  userPoolId: string
): Promise<GroupType[]> {
  const out: GroupType[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListGroupsCommand({ UserPoolId: userPoolId, NextToken: next, Limit: 60 })
    );
    out.push(...(res.Groups ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export interface UserPoolResourceServerInput {
  userPoolId: string;
  declaredIdentifiers: string[];
  liveResourceServers: { identifier: string; label?: string | undefined }[];
}

export function diffUserPoolResourceServers(input: UserPoolResourceServerInput): AddedChild[] {
  const { userPoolId, declaredIdentifiers, liveResourceServers } = input;
  const declared = new Set(declaredIdentifiers);
  const added: AddedChild[] = [];
  for (const rs of liveResourceServers) {
    if (declared.has(rs.identifier)) continue;
    added.push({
      resourceType: 'AWS::Cognito::UserPoolResourceServer',
      identifier: `${userPoolId}|${rs.identifier}`,
      label: rs.label ?? rs.identifier,
      live: { Identifier: rs.identifier, UserPoolId: userPoolId },
    });
  }
  return added;
}

async function pageUserPoolResourceServers(
  client: CognitoIdentityProviderClient,
  userPoolId: string
): Promise<ResourceServerType[]> {
  const out: ResourceServerType[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListResourceServersCommand({ UserPoolId: userPoolId, NextToken: next, MaxResults: 50 })
    );
    out.push(...(res.ResourceServers ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

// Cognito's built-in `Cognito` provider is never an out-of-band add.
const BUILTIN_COGNITO_PROVIDER_NAME = 'Cognito';

export interface UserPoolIdentityProviderInput {
  userPoolId: string;
  declaredProviderNames: string[];
  liveProviders: { providerName: string; label?: string | undefined }[];
}

export function diffUserPoolIdentityProviders(input: UserPoolIdentityProviderInput): AddedChild[] {
  const { userPoolId, declaredProviderNames, liveProviders } = input;
  const declared = new Set(declaredProviderNames);
  const added: AddedChild[] = [];
  for (const p of liveProviders) {
    if (p.providerName === BUILTIN_COGNITO_PROVIDER_NAME) continue;
    if (declared.has(p.providerName)) continue;
    added.push({
      resourceType: 'AWS::Cognito::UserPoolIdentityProvider',
      identifier: `${userPoolId}|${p.providerName}`,
      label: p.label ?? p.providerName,
      live: { ProviderName: p.providerName, UserPoolId: userPoolId },
    });
  }
  return added;
}

async function pageUserPoolIdentityProviders(
  client: CognitoIdentityProviderClient,
  userPoolId: string
): Promise<ProviderDescription[]> {
  const out: ProviderDescription[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListIdentityProvidersCommand({ UserPoolId: userPoolId, NextToken: next, MaxResults: 60 })
    );
    out.push(...(res.Providers ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export interface UserPoolDomainChildInput {
  userPoolId: string;
  declaredDomains: string[];
  liveDomains: { domain: string; custom?: boolean }[];
}

export function diffUserPoolDomainChildren(input: UserPoolDomainChildInput): AddedChild[] {
  const { userPoolId, declaredDomains, liveDomains } = input;
  const declared = new Set(declaredDomains);
  const added: AddedChild[] = [];
  for (const d of liveDomains) {
    if (declared.has(d.domain)) continue;
    added.push({
      resourceType: 'AWS::Cognito::UserPoolDomain',
      identifier: `${userPoolId}|${d.domain}`,
      label: `${d.domain} (hosted UI domain)`,
      live: { Domain: d.domain, UserPoolId: userPoolId },
    });
  }
  return added;
}

export async function openSearchDomainTargetsPool(
  region: string,
  userPoolId: string
): Promise<boolean> {
  try {
    const os = new OpenSearchClient({ region, ...READ_RETRY });
    const list = await os.send(new ListDomainNamesCommand({}));
    const domainNames = (list.DomainNames ?? [])
      .map((d) => d.DomainName)
      .filter((n): n is string => typeof n === 'string');
    if (domainNames.length === 0) return false;
    // DescribeDomains accepts at most 5 names per call.
    for (let i = 0; i < domainNames.length; i += 5) {
      const batch = domainNames.slice(i, i + 5);
      const desc = await os.send(new DescribeDomainsCommand({ DomainNames: batch }));
      const match = (desc.DomainStatusList ?? []).some(
        (d) => d.CognitoOptions?.Enabled === true && d.CognitoOptions.UserPoolId === userPoolId
      );
      if (match) return true;
    }
    return false;
  } catch {
    // Fail closed to corroborated: a read error must never produce a false `added`.
    return true;
  }
}

async function enumerateUserPoolChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const userPoolId = parent.physicalId;
  if (!userPoolId) return [];

  const declaredClientIds: string[] = [];
  const declaredGroupNames: string[] = [];
  const declaredResourceServerIdentifiers: string[] = [];
  const declaredProviderNames: string[] = [];
  const declaredDomains: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::Cognito::UserPoolClient' &&
      parentRefMatches(r.declared.UserPoolId, userPoolId) &&
      r.physicalId
    ) {
      declaredClientIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::Cognito::UserPoolGroup' &&
      parentRefMatches(r.declared.UserPoolId, userPoolId)
    ) {
      const name = typeof r.declared.GroupName === 'string' ? r.declared.GroupName : r.physicalId;
      if (name) declaredGroupNames.push(name);
    } else if (
      r.resourceType === 'AWS::Cognito::UserPoolResourceServer' &&
      parentRefMatches(r.declared.UserPoolId, userPoolId)
    ) {
      const identifier =
        typeof r.declared.Identifier === 'string' ? r.declared.Identifier : r.physicalId;
      if (identifier) declaredResourceServerIdentifiers.push(identifier);
    } else if (
      r.resourceType === 'AWS::Cognito::UserPoolIdentityProvider' &&
      parentRefMatches(r.declared.UserPoolId, userPoolId)
    ) {
      const providerName =
        typeof r.declared.ProviderName === 'string' ? r.declared.ProviderName : r.physicalId;
      if (providerName) declaredProviderNames.push(providerName);
    } else if (
      r.resourceType === 'AWS::Cognito::UserPoolDomain' &&
      parentRefMatches(r.declared.UserPoolId, userPoolId)
    ) {
      const domain = typeof r.declared.Domain === 'string' ? r.declared.Domain : r.physicalId;
      if (domain) declaredDomains.push(domain);
    }
  }

  const client = new CognitoIdentityProviderClient({ region, ...READ_RETRY });

  const clients = await pageUserPoolClients(client, userPoolId);
  const liveClients = clients
    .filter(
      (c): c is UserPoolClientDescription & { ClientId: string } => typeof c.ClientId === 'string'
    )
    .map((c) => ({ id: c.ClientId, name: c.ClientName, label: c.ClientName ?? c.ClientId }));

  let openSearchCorroborated = desired.resources.some(
    (r) =>
      (r.resourceType === 'AWS::OpenSearchService::Domain' ||
        r.resourceType === 'AWS::Elasticsearch::Domain') &&
      parentRefMatches(
        (r.declared.CognitoOptions as { UserPoolId?: unknown } | undefined)?.UserPoolId,
        userPoolId
      )
  );
  if (
    !openSearchCorroborated &&
    liveClients.some(
      (c) => !declaredClientIds.includes(c.id) && isOpenSearchServiceClient(c.name ?? c.label)
    )
  ) {
    openSearchCorroborated = await openSearchDomainTargetsPool(region, userPoolId);
  }

  const clientAdded = diffUserPoolChildren({
    userPoolId,
    declaredClientIds,
    liveClients,
    openSearchCorroborated,
  });

  const groups = await pageUserPoolGroups(client, userPoolId);
  const liveGroups = groups
    .filter((g): g is GroupType & { GroupName: string } => typeof g.GroupName === 'string')
    .map((g) => ({ name: g.GroupName, roleArn: g.RoleArn }));
  const groupAdded = diffUserPoolGroups({
    userPoolId,
    declaredGroupNames,
    declaredProviderNames,
    liveGroups,
  });

  const resourceServers = await pageUserPoolResourceServers(client, userPoolId);
  const liveResourceServers = resourceServers
    .filter(
      (rs): rs is ResourceServerType & { Identifier: string } => typeof rs.Identifier === 'string'
    )
    .map((rs) => ({ identifier: rs.Identifier, label: rs.Name ?? rs.Identifier }));
  const resourceServerAdded = diffUserPoolResourceServers({
    userPoolId,
    declaredIdentifiers: declaredResourceServerIdentifiers,
    liveResourceServers,
  });

  const providers = await pageUserPoolIdentityProviders(client, userPoolId);
  const liveProviders = providers
    .filter(
      (p): p is ProviderDescription & { ProviderName: string } => typeof p.ProviderName === 'string'
    )
    .map((p) => ({ providerName: p.ProviderName, label: p.ProviderName }));
  const idpAdded = diffUserPoolIdentityProviders({
    userPoolId,
    declaredProviderNames,
    liveProviders,
  });

  const describeRes = await client.send(new DescribeUserPoolCommand({ UserPoolId: userPoolId }));
  const liveDomains: { domain: string; custom?: boolean }[] = [];
  const prefixDomain = describeRes.UserPool?.Domain;
  if (typeof prefixDomain === 'string' && prefixDomain.length > 0) {
    liveDomains.push({ domain: prefixDomain });
  }
  const customDomain = describeRes.UserPool?.CustomDomain;
  if (typeof customDomain === 'string' && customDomain.length > 0) {
    liveDomains.push({ domain: customDomain, custom: true });
  }
  const domainAdded = diffUserPoolDomainChildren({ userPoolId, declaredDomains, liveDomains });

  return [...clientAdded, ...groupAdded, ...resourceServerAdded, ...idpAdded, ...domainAdded];
}

export interface GraphQLApiChildInput {
  declaredDataSourceNames: string[];
  liveDataSources: { name: string; arn: string; label?: string | undefined }[];
  hasUnresolvedDeclaredDataSource?: boolean;
}

export function diffGraphQLApiChildren(input: GraphQLApiChildInput): AddedChild[] {
  if (input.hasUnresolvedDeclaredDataSource) return [];
  const declared = new Set(input.declaredDataSourceNames);
  const added: AddedChild[] = [];
  for (const ds of input.liveDataSources) {
    if (declared.has(ds.name)) continue;
    added.push({
      resourceType: 'AWS::AppSync::DataSource',
      identifier: ds.arn,
      label: ds.label ?? ds.name,
      live: { Name: ds.name, DataSourceArn: ds.arn },
    });
  }
  return added;
}

async function pageDataSources(client: AppSyncClient, apiId: string): Promise<AppSyncDataSource[]> {
  const out: AppSyncDataSource[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListDataSourcesCommand({ apiId, nextToken: next }));
    out.push(...(res.dataSources ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

export interface GraphQLApiResolverInput {
  declaredResolverKeys: string[];
  liveResolvers: { key: string; arn: string; label?: string | undefined }[];
  hasUnresolvedDeclaredResolver?: boolean;
}

export function diffGraphQLApiResolvers(input: GraphQLApiResolverInput): AddedChild[] {
  if (input.hasUnresolvedDeclaredResolver) return [];
  const declared = new Set(input.declaredResolverKeys);
  const added: AddedChild[] = [];
  for (const r of input.liveResolvers) {
    if (declared.has(r.key)) continue;
    added.push({
      resourceType: 'AWS::AppSync::Resolver',
      identifier: r.arn,
      label: r.label ?? r.key,
      live: { ResolverArn: r.arn },
    });
  }
  return added;
}

async function pageTypes(client: AppSyncClient, apiId: string): Promise<string[]> {
  const out: string[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListTypesCommand({ apiId, format: 'SDL', nextToken: next }));
    for (const t of res.types ?? []) {
      if (typeof t.name === 'string') out.push(t.name);
    }
    next = res.nextToken;
  } while (next);
  return out;
}

async function pageResolvers(
  client: AppSyncClient,
  apiId: string,
  typeName: string
): Promise<AppSyncResolver[]> {
  const out: AppSyncResolver[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListResolversCommand({ apiId, typeName, nextToken: next }));
    out.push(...(res.resolvers ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

export interface GraphQLApiFunctionInput {
  declaredFunctionArns: string[];
  liveFunctions: { arn: string; label?: string | undefined }[];
}

export function diffGraphQLApiFunctions(input: GraphQLApiFunctionInput): AddedChild[] {
  const declared = new Set(input.declaredFunctionArns);
  const added: AddedChild[] = [];
  for (const f of input.liveFunctions) {
    if (declared.has(f.arn)) continue;
    added.push({
      resourceType: 'AWS::AppSync::FunctionConfiguration',
      identifier: f.arn,
      label: f.label ?? f.arn,
      live: { FunctionArn: f.arn },
    });
  }
  return added;
}

async function pageAppSyncFunctions(
  client: AppSyncClient,
  apiId: string
): Promise<AppSyncFunctionConfiguration[]> {
  const out: AppSyncFunctionConfiguration[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListAppSyncFunctionsCommand({ apiId, nextToken: next }));
    out.push(...(res.functions ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

// A declared ApiKey's physical id is an ARN; ListApiKeys and CC use the bare key id.

function bareApiKeyId(physicalId: string): string {
  return physicalId.includes('/') ? physicalId.slice(physicalId.lastIndexOf('/') + 1) : physicalId;
}

export interface GraphQLApiApiKeyInput {
  declaredApiKeyIds: string[];
  liveApiKeys: { id: string; label?: string | undefined }[];
  hasUnresolvedDeclaredApiKey?: boolean;
}

export function diffGraphQLApiApiKeys(input: GraphQLApiApiKeyInput): AddedChild[] {
  if (input.hasUnresolvedDeclaredApiKey) return [];
  const declared = new Set(input.declaredApiKeyIds);
  const added: AddedChild[] = [];
  for (const k of input.liveApiKeys) {
    if (declared.has(k.id)) continue;
    added.push({
      resourceType: 'AWS::AppSync::ApiKey',
      identifier: k.id,
      label: k.label ?? k.id,
      live: { ApiKeyId: k.id },
    });
  }
  return added;
}

async function pageApiKeys(client: AppSyncClient, apiId: string): Promise<AppSyncApiKey[]> {
  const out: AppSyncApiKey[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListApiKeysCommand({ apiId, nextToken: next }));
    out.push(...(res.apiKeys ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

function bareApiId(physicalId: string): string {
  return physicalId.includes('/') ? physicalId.slice(physicalId.lastIndexOf('/') + 1) : physicalId;
}

async function enumerateGraphQLApiChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  if (!parent.physicalId) return [];
  const apiId = bareApiId(parent.physicalId);

  const declaredDataSourceNames: string[] = [];
  let datasourceNameUnresolved = false;
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::AppSync::DataSource') continue;
    const declaredApiId = r.declared.ApiId;
    if (declaredApiId !== UNRESOLVED && !hasUnresolved(declaredApiId)) {
      if (typeof declaredApiId !== 'string' || bareApiId(declaredApiId) !== apiId) continue;
    }
    if (r.declared.Name === UNRESOLVED || hasUnresolved(r.declared.Name)) {
      datasourceNameUnresolved = true;
      continue;
    }
    if (typeof r.declared.Name !== 'string') continue;
    declaredDataSourceNames.push(r.declared.Name);
  }

  const declaredResolverKeys: string[] = [];
  let resolverKeyUnresolved = false;
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::AppSync::Resolver') continue;
    const declaredApiId = r.declared.ApiId;
    if (declaredApiId !== UNRESOLVED && !hasUnresolved(declaredApiId)) {
      if (typeof declaredApiId !== 'string' || bareApiId(declaredApiId) !== apiId) continue;
    }
    const { TypeName, FieldName } = r.declared;
    if (
      TypeName === UNRESOLVED ||
      hasUnresolved(TypeName) ||
      FieldName === UNRESOLVED ||
      hasUnresolved(FieldName)
    ) {
      resolverKeyUnresolved = true;
      continue;
    }
    if (typeof TypeName !== 'string' || typeof FieldName !== 'string') continue;
    declaredResolverKeys.push(`${TypeName}|${FieldName}`);
  }

  const declaredFunctionArns: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::AppSync::FunctionConfiguration' || !r.physicalId) continue;
    const declaredApiId = r.declared.ApiId;
    if (declaredApiId !== UNRESOLVED && !hasUnresolved(declaredApiId)) {
      if (typeof declaredApiId !== 'string' || bareApiId(declaredApiId) !== apiId) continue;
    }
    declaredFunctionArns.push(r.physicalId);
  }

  const declaredApiKeyIds: string[] = [];
  let apiKeyIdUnresolved = false;
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::AppSync::ApiKey') continue;
    const declaredApiId = r.declared.ApiId;
    if (declaredApiId !== UNRESOLVED && !hasUnresolved(declaredApiId)) {
      if (typeof declaredApiId !== 'string' || bareApiId(declaredApiId) !== apiId) continue;
    }
    if (!r.physicalId) {
      apiKeyIdUnresolved = true;
      continue;
    }
    declaredApiKeyIds.push(bareApiKeyId(r.physicalId));
  }

  const client = new AppSyncClient({ region, ...READ_RETRY });
  const dataSources = await pageDataSources(client, apiId);
  const liveDataSources = dataSources
    .filter(
      (ds): ds is AppSyncDataSource & { name: string; dataSourceArn: string } =>
        typeof ds.name === 'string' && typeof ds.dataSourceArn === 'string'
    )
    .map((ds) => ({
      name: ds.name,
      arn: ds.dataSourceArn,
      label: ds.type ? `${ds.type} ${ds.name}` : ds.name,
    }));
  const datasourceAdded = diffGraphQLApiChildren({
    declaredDataSourceNames,
    liveDataSources,
    hasUnresolvedDeclaredDataSource: datasourceNameUnresolved,
  });

  const types = await pageTypes(client, apiId);
  const liveResolvers: { key: string; arn: string; label?: string | undefined }[] = [];
  for (const typeName of types) {
    for (const r of await pageResolvers(client, apiId, typeName)) {
      if (typeof r.resolverArn !== 'string') continue;
      if (typeof r.typeName !== 'string' || typeof r.fieldName !== 'string') continue;
      liveResolvers.push({
        key: `${r.typeName}|${r.fieldName}`,
        arn: r.resolverArn,
        label: `${r.typeName}.${r.fieldName}`,
      });
    }
  }
  const resolverAdded = diffGraphQLApiResolvers({
    declaredResolverKeys,
    liveResolvers,
    hasUnresolvedDeclaredResolver: resolverKeyUnresolved,
  });

  const functions = await pageAppSyncFunctions(client, apiId);
  const liveFunctions = functions
    .filter(
      (f): f is AppSyncFunctionConfiguration & { functionArn: string } =>
        typeof f.functionArn === 'string'
    )
    .map((f) => ({ arn: f.functionArn, label: f.name ?? f.functionArn }));
  const functionAdded = diffGraphQLApiFunctions({ declaredFunctionArns, liveFunctions });

  const apiKeys = await pageApiKeys(client, apiId);
  const liveApiKeys = apiKeys
    .filter((k): k is AppSyncApiKey & { id: string } => typeof k.id === 'string')
    .map((k) => ({ id: k.id, label: k.description ? `${k.id} (${k.description})` : k.id }));
  const apiKeyAdded = diffGraphQLApiApiKeys({
    declaredApiKeyIds,
    liveApiKeys,
    hasUnresolvedDeclaredApiKey: apiKeyIdUnresolved,
  });

  return [...datasourceAdded, ...resolverAdded, ...functionAdded, ...apiKeyAdded];
}

// CC identifier order differs: MetricFilter is LogGroupName|FilterName, SubscriptionFilter is
// FilterName|LogGroupName.
function diffLogGroupFilters(
  logGroupName: string,
  resourceType: string,
  declaredFilterNames: string[],
  liveFilters: { name: string; label?: string | undefined }[],
  identifierOf: (filterName: string) => string
): AddedChild[] {
  const declared = new Set(declaredFilterNames);
  const added: AddedChild[] = [];
  for (const f of liveFilters) {
    if (declared.has(f.name)) continue;
    added.push({
      resourceType,
      identifier: identifierOf(f.name),
      label: f.label ?? f.name,
      live: { FilterName: f.name, LogGroupName: logGroupName },
      // Pass the exact FilterName: it may contain `|`, so splitting the composite identifier is
      // wrong.
      siblingLookupId: f.name,
    });
  }
  return added;
}

export interface LogGroupChildInput {
  logGroupName: string;
  declaredFilterNames: string[];
  liveFilters: { name: string; label?: string | undefined }[];
}

export function diffLogGroupChildren(input: LogGroupChildInput): AddedChild[] {
  return diffLogGroupFilters(
    input.logGroupName,
    'AWS::Logs::MetricFilter',
    input.declaredFilterNames,
    input.liveFilters,
    (name) => `${input.logGroupName}|${name}`
  );
}

export interface LogGroupSubscriptionInput {
  logGroupName: string;
  declaredFilterNames: string[];
  liveFilters: { name: string; label?: string | undefined }[];
}

export function diffLogGroupSubscriptionFilters(input: LogGroupSubscriptionInput): AddedChild[] {
  return diffLogGroupFilters(
    input.logGroupName,
    'AWS::Logs::SubscriptionFilter',
    input.declaredFilterNames,
    input.liveFilters,
    (name) => `${name}|${input.logGroupName}`
  );
}

async function pageMetricFilters(
  client: CloudWatchLogsClient,
  logGroupName: string
): Promise<CwlMetricFilter[]> {
  const out: CwlMetricFilter[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeMetricFiltersCommand({ logGroupName, nextToken: next })
    );
    out.push(...(res.metricFilters ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

async function pageSubscriptionFilters(
  client: CloudWatchLogsClient,
  logGroupName: string
): Promise<CwlSubscriptionFilter[]> {
  const out: CwlSubscriptionFilter[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeSubscriptionFiltersCommand({ logGroupName, nextToken: next })
    );
    out.push(...(res.subscriptionFilters ?? []));
    next = res.nextToken;
  } while (next);
  return out;
}

// Non-Standard log classes reject some child APIs with ValidationException; that means no
// children.
export async function tolerateNonStandardLogClass<T>(call: () => Promise<T[]>): Promise<T[]> {
  try {
    return await call();
  } catch (e) {
    const err = e as { name?: unknown; message?: unknown };
    const msg = typeof err.message === 'string' ? err.message : '';
    if (err.name === 'ValidationException' && msg.includes('Standard log class')) return [];
    throw e;
  }
}

async function enumerateLogGroupChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const logGroupName = parent.physicalId;
  if (!logGroupName) return [];

  const declaredFilterNames: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType !== 'AWS::Logs::MetricFilter' ||
      !parentRefMatches(r.declared.LogGroupName, logGroupName)
    ) {
      continue;
    }
    const name = typeof r.declared.FilterName === 'string' ? r.declared.FilterName : r.physicalId;
    if (name) declaredFilterNames.push(name);
  }

  const declaredSubscriptionNames: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType !== 'AWS::Logs::SubscriptionFilter' ||
      !parentRefMatches(r.declared.LogGroupName, logGroupName)
    ) {
      continue;
    }
    const name = typeof r.declared.FilterName === 'string' ? r.declared.FilterName : r.physicalId;
    if (name) declaredSubscriptionNames.push(name);
  }

  const client = new CloudWatchLogsClient({ region, ...READ_RETRY });
  const filters = await tolerateNonStandardLogClass(() => pageMetricFilters(client, logGroupName));
  const liveFilters = filters
    .filter((f): f is CwlMetricFilter & { filterName: string } => typeof f.filterName === 'string')
    .map((f) => ({ name: f.filterName }));
  const subs = await tolerateNonStandardLogClass(() =>
    pageSubscriptionFilters(client, logGroupName)
  );
  const liveSubs = subs
    .filter(
      (f): f is CwlSubscriptionFilter & { filterName: string } => typeof f.filterName === 'string'
    )
    .map((f) => ({ name: f.filterName }));

  return [
    ...diffLogGroupChildren({ logGroupName, declaredFilterNames, liveFilters }),
    ...diffLogGroupSubscriptionFilters({
      logGroupName,
      declaredFilterNames: declaredSubscriptionNames,
      liveFilters: liveSubs,
    }),
  ];
}

export interface LoadBalancerChildInput {
  declaredListenerArns: string[];
  liveListeners: { arn: string; label?: string | undefined }[];
}

export function diffLoadBalancerChildren(input: LoadBalancerChildInput): AddedChild[] {
  const declared = new Set(input.declaredListenerArns);
  const added: AddedChild[] = [];
  for (const l of input.liveListeners) {
    if (declared.has(l.arn)) continue;
    added.push({
      resourceType: 'AWS::ElasticLoadBalancingV2::Listener',
      identifier: l.arn,
      label: l.label ?? l.arn,
      live: { ListenerArn: l.arn },
    });
  }
  return added;
}

async function pageListeners(
  client: ElasticLoadBalancingV2Client,
  loadBalancerArn: string
): Promise<Elbv2Listener[]> {
  const out: Elbv2Listener[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new DescribeListenersCommand({ LoadBalancerArn: loadBalancerArn, Marker: marker })
    );
    out.push(...(res.Listeners ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

async function enumerateLoadBalancerChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const lbArn = parent.physicalId;
  if (!lbArn) return [];

  const declaredListenerArns: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::ElasticLoadBalancingV2::Listener' &&
      parentRefMatches(r.declared.LoadBalancerArn, lbArn) &&
      r.physicalId
    ) {
      declaredListenerArns.push(r.physicalId);
    }
  }

  const client = new ElasticLoadBalancingV2Client({ region, ...READ_RETRY });
  const listeners = await pageListeners(client, lbArn);
  const liveListeners = listeners
    .filter((l): l is Elbv2Listener & { ListenerArn: string } => typeof l.ListenerArn === 'string')
    .map((l) => ({ arn: l.ListenerArn, label: `${l.Protocol}:${l.Port}` }));

  return diffLoadBalancerChildren({ declaredListenerArns, liveListeners });
}

export interface ListenerChildInput {
  declaredRuleArns: string[];
  liveRules: { arn: string; label?: string | undefined }[];
}

export function diffListenerChildren(input: ListenerChildInput): AddedChild[] {
  const declared = new Set(input.declaredRuleArns);
  const added: AddedChild[] = [];
  for (const r of input.liveRules) {
    if (declared.has(r.arn)) continue;
    added.push({
      resourceType: 'AWS::ElasticLoadBalancingV2::ListenerRule',
      identifier: r.arn,
      label: r.label ?? r.arn,
      live: { RuleArn: r.arn },
    });
  }
  return added;
}

async function pageListenerRules(
  client: ElasticLoadBalancingV2Client,
  listenerArn: string
): Promise<Elbv2Rule[]> {
  const out: Elbv2Rule[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new DescribeRulesCommand({ ListenerArn: listenerArn, Marker: marker })
    );
    out.push(...(res.Rules ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

async function enumerateListenerChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const listenerArn = parent.physicalId;
  if (!listenerArn) return [];
  // DescribeRules rejects gateway (GWLB) listener ARNs; they have no rules.
  if (listenerArn.includes(':listener/gwy/')) return [];

  const declaredRuleArns: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::ElasticLoadBalancingV2::ListenerRule' &&
      parentRefMatches(r.declared.ListenerArn, listenerArn) &&
      r.physicalId
    ) {
      declaredRuleArns.push(r.physicalId);
    }
  }

  const client = new ElasticLoadBalancingV2Client({ region, ...READ_RETRY });
  const rules = await pageListenerRules(client, listenerArn);
  const liveRules = rules
    .filter(
      (r): r is Elbv2Rule & { RuleArn: string } =>
        typeof r.RuleArn === 'string' && r.IsDefault !== true
    )
    .map((r) => ({ arn: r.RuleArn, label: r.Priority ? `priority ${r.Priority}` : r.RuleArn }));

  return diffListenerChildren({ declaredRuleArns, liveRules });
}

export interface VpcChildInput {
  declaredSubnetIds: string[];
  liveSubnets: { id: string; label?: string | undefined }[];
}

export function diffVpcChildren(input: VpcChildInput): AddedChild[] {
  const declared = new Set(input.declaredSubnetIds);
  const added: AddedChild[] = [];
  for (const s of input.liveSubnets) {
    if (declared.has(s.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::Subnet',
      identifier: s.id,
      label: s.label ?? s.id,
      live: { SubnetId: s.id },
    });
  }
  return added;
}

export interface VpcEndpointChildInput {
  declaredEndpointIds: string[];
  liveEndpoints: { id: string; label?: string | undefined }[];
}

export function diffVpcEndpointChildren(input: VpcEndpointChildInput): AddedChild[] {
  const declared = new Set(input.declaredEndpointIds);
  const added: AddedChild[] = [];
  for (const e of input.liveEndpoints) {
    if (declared.has(e.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::VPCEndpoint',
      identifier: e.id,
      label: e.label ?? e.id,
      live: { Id: e.id },
    });
  }
  return added;
}

export interface VpcRouteTableChildInput {
  declaredRouteTableIds: string[];
  liveRouteTables: { id: string; label?: string | undefined }[];
}

export function diffVpcRouteTableChildren(input: VpcRouteTableChildInput): AddedChild[] {
  const declared = new Set(input.declaredRouteTableIds);
  const added: AddedChild[] = [];
  for (const rt of input.liveRouteTables) {
    if (declared.has(rt.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::RouteTable',
      identifier: rt.id,
      label: rt.label ?? rt.id,
      live: { RouteTableId: rt.id },
    });
  }
  return added;
}

export interface VpcNaclChildInput {
  declaredNaclIds: string[];
  liveNacls: { id: string; label?: string | undefined }[];
}

export function diffVpcNaclChildren(input: VpcNaclChildInput): AddedChild[] {
  const declared = new Set(input.declaredNaclIds);
  const added: AddedChild[] = [];
  for (const n of input.liveNacls) {
    if (declared.has(n.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::NetworkAcl',
      identifier: n.id,
      label: n.label ?? n.id,
      live: { Id: n.id },
    });
  }
  return added;
}

export interface SubnetRouteTableAssociationChildInput {
  declaredAssociationIds: string[];
  liveAssociations: {
    id: string;
    subnetId?: string | undefined;
    routeTableId?: string | undefined;
  }[];
}

export function diffSubnetRouteTableAssociationChildren(
  input: SubnetRouteTableAssociationChildInput
): AddedChild[] {
  const declared = new Set(input.declaredAssociationIds);
  const added: AddedChild[] = [];
  for (const a of input.liveAssociations) {
    if (declared.has(a.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::SubnetRouteTableAssociation',
      identifier: a.id,
      label: a.subnetId ? `${a.subnetId} -> ${a.routeTableId ?? '?'}` : a.id,
      live: { Id: a.id, SubnetId: a.subnetId, RouteTableId: a.routeTableId },
    });
  }
  return added;
}

export interface VpcGatewayAttachmentChildInput {
  vpcId: string;
  hasDeclaredIgwAttachment: boolean;
  liveInternetGatewayId?: string | undefined;
}

export function diffVpcGatewayAttachmentChildren(
  input: VpcGatewayAttachmentChildInput
): AddedChild[] {
  const { vpcId, hasDeclaredIgwAttachment, liveInternetGatewayId } = input;
  if (!liveInternetGatewayId || hasDeclaredIgwAttachment) return [];
  return [
    {
      resourceType: 'AWS::EC2::VPCGatewayAttachment',
      identifier: `IGW|${vpcId}`,
      label: `${liveInternetGatewayId} -> ${vpcId}`,
      live: { AttachmentType: 'IGW', InternetGatewayId: liveInternetGatewayId, VpcId: vpcId },
    },
  ];
}

export interface VpcCidrBlockChildInput {
  vpcId: string;
  declaredCidrs: string[];
  liveCidrBlocks: { associationId: string; cidr: string }[];
}

export function diffVpcCidrBlockChildren(input: VpcCidrBlockChildInput): AddedChild[] {
  const declared = new Set(input.declaredCidrs);
  const added: AddedChild[] = [];
  for (const b of input.liveCidrBlocks) {
    if (declared.has(b.cidr)) continue;
    added.push({
      resourceType: 'AWS::EC2::VPCCidrBlock',
      identifier: `${b.associationId}|${input.vpcId}`,
      label: b.cidr,
      live: { Id: b.associationId, VpcId: input.vpcId, CidrBlock: b.cidr },
    });
  }
  return added;
}

// Users cannot create `aws:` tags; the CloudFront VPC-origin tag is dot-namespaced and forgeable
// (accepted).
export function isAwsManagedSecurityGroup(tags: Ec2Tag[] | undefined): boolean {
  return (tags ?? []).some(
    (t) =>
      typeof t.Key === 'string' &&
      (t.Key.startsWith('aws:') ||
        t.Key.startsWith('kubernetes.io/cluster/') ||
        t.Key === 'aws.cloudfront.vpcorigin')
  );
}

export interface VpcSecurityGroupChildInput {
  declaredSecurityGroupIds: string[];
  liveSecurityGroups: { id: string; label?: string | undefined }[];
}

export function diffVpcSecurityGroupChildren(input: VpcSecurityGroupChildInput): AddedChild[] {
  const declared = new Set(input.declaredSecurityGroupIds);
  const added: AddedChild[] = [];
  for (const g of input.liveSecurityGroups) {
    if (declared.has(g.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::SecurityGroup',
      identifier: g.id,
      label: g.label ?? g.id,
      live: { Id: g.id },
    });
  }
  return added;
}

const NAT_GATEWAY_GONE_STATES = new Set(['deleted', 'deleting', 'failed']);

// Deleted NAT gateways stay visible in DescribeNatGateways for a while.
export interface VpcNatGatewayChildInput {
  declaredNatGatewayIds: string[];
  liveNatGateways: { id: string; state?: string | undefined; label?: string | undefined }[];
}

export function diffVpcNatGatewayChildren(input: VpcNatGatewayChildInput): AddedChild[] {
  const declared = new Set(input.declaredNatGatewayIds);
  const added: AddedChild[] = [];
  for (const n of input.liveNatGateways) {
    if (n.state !== undefined && NAT_GATEWAY_GONE_STATES.has(n.state)) continue;
    if (declared.has(n.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::NatGateway',
      identifier: n.id,
      label: n.label ?? n.id,
      live: { NatGatewayId: n.id },
    });
  }
  return added;
}

export interface VpcFlowLogChildInput {
  declaredFlowLogIds: string[];
  liveFlowLogs: { id: string; label?: string | undefined }[];
}

export function diffVpcFlowLogChildren(input: VpcFlowLogChildInput): AddedChild[] {
  const declared = new Set(input.declaredFlowLogIds);
  const added: AddedChild[] = [];
  for (const f of input.liveFlowLogs) {
    if (declared.has(f.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::FlowLog',
      identifier: f.id,
      label: f.label ?? f.id,
      live: { Id: f.id },
    });
  }
  return added;
}

async function pageSecurityGroups(client: EC2Client, vpcId: string): Promise<Ec2SecurityGroup[]> {
  const out: Ec2SecurityGroup[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeSecurityGroupsCommand({
        Filters: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.SecurityGroups ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageSubnets(client: EC2Client, vpcId: string): Promise<Ec2Subnet[]> {
  const out: Ec2Subnet[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeSubnetsCommand({
        Filters: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.Subnets ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

const SERVICE_MANAGED_VPCE_TAG_KEYS = new Set(['AWSMSKManaged']);
export function isServiceManagedVpcEndpoint(e: Ec2VpcEndpoint): boolean {
  return (e.Tags ?? []).some(
    (t) => typeof t.Key === 'string' && SERVICE_MANAGED_VPCE_TAG_KEYS.has(t.Key)
  );
}

async function pageVpcEndpoints(client: EC2Client, vpcId: string): Promise<Ec2VpcEndpoint[]> {
  const out: Ec2VpcEndpoint[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeVpcEndpointsCommand({
        Filters: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.VpcEndpoints ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageVpcRouteTables(client: EC2Client, vpcId: string): Promise<Ec2RouteTable[]> {
  const out: Ec2RouteTable[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeRouteTablesCommand({
        Filters: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.RouteTables ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageNetworkAcls(client: EC2Client, vpcId: string): Promise<Ec2NetworkAcl[]> {
  const out: Ec2NetworkAcl[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeNetworkAclsCommand({
        Filters: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.NetworkAcls ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageInternetGateways(
  client: EC2Client,
  vpcId: string
): Promise<Ec2InternetGateway[]> {
  const out: Ec2InternetGateway[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeInternetGatewaysCommand({
        Filters: [{ Name: 'attachment.vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.InternetGateways ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageNatGateways(client: EC2Client, vpcId: string): Promise<Ec2NatGateway[]> {
  const out: Ec2NatGateway[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeNatGatewaysCommand({
        Filter: [{ Name: 'vpc-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.NatGateways ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageFlowLogs(client: EC2Client, vpcId: string): Promise<Ec2FlowLog[]> {
  const out: Ec2FlowLog[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeFlowLogsCommand({
        Filter: [{ Name: 'resource-id', Values: [vpcId] }],
        NextToken: next,
      })
    );
    out.push(...(res.FlowLogs ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function describeVpc(client: EC2Client, vpcId: string): Promise<Ec2Vpc | undefined> {
  const res = await client.send(new DescribeVpcsCommand({ VpcIds: [vpcId] }));
  return res.Vpcs?.[0];
}

export async function enumerateVpcChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const vpcId = parent.physicalId;
  if (!vpcId) return [];

  const declaredSubnetIds: string[] = [];
  const declaredEndpointIds: string[] = [];
  const declaredRouteTableIds: string[] = [];
  const declaredNaclIds: string[] = [];
  const declaredSecurityGroupIds: string[] = [];
  for (const r of desired.resources) {
    if (!parentRefMatches(r.declared.VpcId, vpcId) || !r.physicalId) continue;
    if (r.resourceType === 'AWS::EC2::Subnet') {
      declaredSubnetIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::EC2::VPCEndpoint') {
      declaredEndpointIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::EC2::RouteTable') {
      declaredRouteTableIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::EC2::NetworkAcl') {
      declaredNaclIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::EC2::SecurityGroup') {
      declaredSecurityGroupIds.push(r.physicalId);
    }
  }

  // NatGateways have no VpcId in the template; the live list is already VPC-filtered.
  const declaredNatGatewayIds: string[] = [];
  const declaredFlowLogIds: string[] = [];
  for (const r of desired.resources) {
    if (!r.physicalId) continue;
    if (r.resourceType === 'AWS::EC2::NatGateway') {
      declaredNatGatewayIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::EC2::FlowLog' &&
      parentRefMatches(r.declared.ResourceId, vpcId)
    ) {
      declaredFlowLogIds.push(r.physicalId);
    }
  }

  const declaredAssociationIds: string[] = [];
  let hasDeclaredIgwAttachment = false;
  const declaredCidrs: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType === 'AWS::EC2::SubnetRouteTableAssociation') {
      if (r.physicalId) declaredAssociationIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::EC2::VPCGatewayAttachment' &&
      parentRefMatches(r.declared.VpcId, vpcId) &&
      r.declared.InternetGatewayId != null
    ) {
      hasDeclaredIgwAttachment = true;
    } else if (
      r.resourceType === 'AWS::EC2::VPCCidrBlock' &&
      parentRefMatches(r.declared.VpcId, vpcId)
    ) {
      const cidr = r.declared.CidrBlock ?? r.declared.Ipv6CidrBlock;
      if (typeof cidr === 'string') declaredCidrs.push(cidr);
    }
  }

  const client = new EC2Client({ region, ...READ_RETRY });
  const subnets = await pageSubnets(client, vpcId);
  const liveSubnets = subnets
    .filter((s): s is Ec2Subnet & { SubnetId: string } => typeof s.SubnetId === 'string')
    .map((s) => ({ id: s.SubnetId, label: s.CidrBlock ? `${s.CidrBlock}` : s.SubnetId }));

  const endpoints = await pageVpcEndpoints(client, vpcId);
  const liveEndpoints = endpoints
    .filter(
      (e): e is Ec2VpcEndpoint & { VpcEndpointId: string } => typeof e.VpcEndpointId === 'string'
    )
    .filter((e) => !isServiceManagedVpcEndpoint(e))
    .map((e) => ({ id: e.VpcEndpointId, label: e.ServiceName ?? e.VpcEndpointId }));

  const routeTables = await pageVpcRouteTables(client, vpcId);
  const liveRouteTables = routeTables
    .filter(
      (rt): rt is Ec2RouteTable & { RouteTableId: string } => typeof rt.RouteTableId === 'string'
    )
    .filter((rt) => !(rt.Associations ?? []).some((a) => a.Main === true))
    .map((rt) => ({ id: rt.RouteTableId, label: rt.RouteTableId }));

  const liveAssociations = routeTables
    .flatMap((rt) => rt.Associations ?? [])
    .filter(
      (a): a is Ec2RouteTableAssociation & { RouteTableAssociationId: string } =>
        typeof a.RouteTableAssociationId === 'string' &&
        a.Main !== true &&
        typeof a.SubnetId === 'string'
    )
    .map((a) => ({
      id: a.RouteTableAssociationId,
      subnetId: a.SubnetId,
      routeTableId: a.RouteTableId,
    }));

  const nacls = await pageNetworkAcls(client, vpcId);
  const liveNacls = nacls
    .filter(
      (n): n is Ec2NetworkAcl & { NetworkAclId: string } => typeof n.NetworkAclId === 'string'
    )
    .filter((n) => n.IsDefault !== true)
    .map((n) => ({ id: n.NetworkAclId, label: n.NetworkAclId }));

  const internetGateways = await pageInternetGateways(client, vpcId);
  const liveInternetGatewayId = internetGateways.find(
    (igw): igw is Ec2InternetGateway & { InternetGatewayId: string } =>
      typeof igw.InternetGatewayId === 'string'
  )?.InternetGatewayId;

  const vpc = await describeVpc(client, vpcId);
  const primaryCidr = typeof vpc?.CidrBlock === 'string' ? vpc.CidrBlock : undefined;
  const liveCidrBlocks: { associationId: string; cidr: string }[] = [];
  for (const b of vpc?.CidrBlockAssociationSet ?? []) {
    if (typeof b.AssociationId !== 'string' || typeof b.CidrBlock !== 'string') continue;
    if (b.CidrBlock === primaryCidr) continue;
    liveCidrBlocks.push({ associationId: b.AssociationId, cidr: b.CidrBlock });
  }
  for (const b of vpc?.Ipv6CidrBlockAssociationSet ?? []) {
    if (typeof b.AssociationId !== 'string' || typeof b.Ipv6CidrBlock !== 'string') continue;
    liveCidrBlocks.push({ associationId: b.AssociationId, cidr: b.Ipv6CidrBlock });
  }

  const securityGroups = await pageSecurityGroups(client, vpcId);
  const liveSecurityGroups = securityGroups
    .filter(
      (g): g is Ec2SecurityGroup & { GroupId: string } =>
        typeof g.GroupId === 'string' &&
        g.GroupName !== 'default' &&
        !isAwsManagedSecurityGroup(g.Tags)
    )
    .map((g) => ({ id: g.GroupId, label: g.GroupName ?? g.GroupId }));

  const natGateways = await pageNatGateways(client, vpcId);
  const liveNatGateways = natGateways
    .filter(
      (n): n is Ec2NatGateway & { NatGatewayId: string } => typeof n.NatGatewayId === 'string'
    )
    .map((n) => ({
      id: n.NatGatewayId,
      state: n.State as string | undefined,
      label: n.SubnetId ? `${n.NatGatewayId} (${n.SubnetId})` : n.NatGatewayId,
    }));

  const flowLogs = await pageFlowLogs(client, vpcId);
  const liveFlowLogs = flowLogs
    .filter((f): f is Ec2FlowLog & { FlowLogId: string } => typeof f.FlowLogId === 'string')
    .map((f) => ({
      id: f.FlowLogId,
      label: f.LogDestination ?? f.LogGroupName ?? f.FlowLogId,
    }));

  return [
    ...diffVpcChildren({ declaredSubnetIds, liveSubnets }),
    ...diffVpcEndpointChildren({ declaredEndpointIds, liveEndpoints }),
    ...diffVpcRouteTableChildren({ declaredRouteTableIds, liveRouteTables }),
    ...diffVpcNaclChildren({ declaredNaclIds, liveNacls }),
    ...diffSubnetRouteTableAssociationChildren({ declaredAssociationIds, liveAssociations }),
    ...diffVpcGatewayAttachmentChildren({
      vpcId,
      hasDeclaredIgwAttachment,
      liveInternetGatewayId,
    }),
    ...diffVpcCidrBlockChildren({ vpcId, declaredCidrs, liveCidrBlocks }),
    ...diffVpcSecurityGroupChildren({ declaredSecurityGroupIds, liveSecurityGroups }),
    ...diffVpcNatGatewayChildren({ declaredNatGatewayIds, liveNatGateways }),
    ...diffVpcFlowLogChildren({ declaredFlowLogIds, liveFlowLogs }),
  ];
}

// RuleNumber 32767 is the AWS-created default deny rule on every NACL.

const NACL_DEFAULT_RULE_NUMBER = 32767;

export interface NetworkAclEntryChildInput {
  naclId: string;
  declaredEntryKeys: string[];
  liveEntries: {
    ruleNumber: number;
    egress: boolean;
    cidr?: string | undefined;
    ruleAction?: string | undefined;
  }[];
}

export function diffNetworkAclEntryChildren(input: NetworkAclEntryChildInput): AddedChild[] {
  const { naclId, declaredEntryKeys, liveEntries } = input;
  const declared = new Set(declaredEntryKeys);
  const added: AddedChild[] = [];
  for (const e of liveEntries) {
    const key = `${e.ruleNumber}|${e.egress}`;
    if (declared.has(key)) continue;
    const dir = e.egress ? 'egress' : 'ingress';
    const detail = [e.ruleAction, e.cidr].filter((v) => v != null).join(' ');
    added.push({
      resourceType: 'AWS::EC2::NetworkAclEntry',
      // CC cannot read or delete NACL entries; this composite is for report/record only.
      identifier: `${naclId}|${e.ruleNumber}|${e.egress}`,
      label: `#${e.ruleNumber} ${dir}${detail ? ` ${detail}` : ''}`,
      live: {
        NetworkAclId: naclId,
        RuleNumber: e.ruleNumber,
        Egress: e.egress,
        ...(e.ruleAction != null ? { RuleAction: e.ruleAction } : {}),
        ...(e.cidr != null ? { CidrBlock: e.cidr } : {}),
      },
    });
  }
  return added;
}

async function describeNetworkAcl(
  client: EC2Client,
  naclId: string
): Promise<Ec2NetworkAcl | undefined> {
  const res = await client.send(new DescribeNetworkAclsCommand({ NetworkAclIds: [naclId] }));
  return res.NetworkAcls?.[0];
}

export async function enumerateNetworkAclChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const naclId = parent.physicalId;
  if (!naclId) return [];

  const declaredEntryKeys: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType !== 'AWS::EC2::NetworkAclEntry' ||
      !parentRefMatches(r.declared.NetworkAclId, naclId)
    ) {
      continue;
    }
    const ruleNumber = r.declared.RuleNumber;
    const egress = r.declared.Egress === true;
    if (typeof ruleNumber === 'number') declaredEntryKeys.push(`${ruleNumber}|${egress}`);
  }

  const client = new EC2Client({ region, ...READ_RETRY });
  const nacl = await describeNetworkAcl(client, naclId);
  const liveEntries = (nacl?.Entries ?? [])
    .filter(
      (e): e is Ec2NetworkAclEntry & { RuleNumber: number; Egress: boolean } =>
        typeof e.RuleNumber === 'number' && typeof e.Egress === 'boolean'
    )
    .filter((e) => e.RuleNumber !== NACL_DEFAULT_RULE_NUMBER)
    .map((e) => ({
      ruleNumber: e.RuleNumber,
      egress: e.Egress,
      cidr: e.CidrBlock ?? e.Ipv6CidrBlock,
      ruleAction: e.RuleAction,
    }));

  return diffNetworkAclEntryChildren({ naclId, declaredEntryKeys, liveEntries });
}

export interface RouteTableChildInput {
  routeTableId: string;
  declaredCidrs: string[];
  liveRoutes: { cidr: string }[];
  // A declared route with an UNRESOLVED destination could be any live route, so report none as
  // added.
  hasUnresolvedDeclaredRoute?: boolean;
}

export function diffRouteTableChildren(input: RouteTableChildInput): AddedChild[] {
  const { routeTableId, declaredCidrs, liveRoutes, hasUnresolvedDeclaredRoute } = input;
  if (hasUnresolvedDeclaredRoute) return [];
  const declared = new Set(declaredCidrs);
  const added: AddedChild[] = [];
  for (const route of liveRoutes) {
    if (declared.has(route.cidr)) continue;
    added.push({
      resourceType: 'AWS::EC2::Route',
      identifier: `${routeTableId}|${route.cidr}`,
      label: route.cidr,
      live: { RouteTableId: routeTableId, CidrBlock: route.cidr },
    });
  }
  return added;
}

async function describeRouteTable(client: EC2Client, routeTableId: string): Promise<Ec2Route[]> {
  const res = await client.send(new DescribeRouteTablesCommand({ RouteTableIds: [routeTableId] }));
  return res.RouteTables?.[0]?.Routes ?? [];
}

export function routeDestination(route: Ec2Route): string | undefined {
  if (typeof route.DestinationCidrBlock === 'string') return route.DestinationCidrBlock;
  if (typeof route.DestinationIpv6CidrBlock === 'string') return route.DestinationIpv6CidrBlock;
  if (typeof route.DestinationPrefixListId === 'string') return route.DestinationPrefixListId;
  return undefined;
}

// Gateway VPC endpoints own their prefix-list `vpce-` routes (deleting one cuts S3/DynamoDB);
// propagated routes are not declarable.
export function isEnumerableRoute(route: Ec2Route): boolean {
  const isGatewayEndpointManaged =
    typeof route.DestinationPrefixListId === 'string' &&
    typeof route.GatewayId === 'string' &&
    route.GatewayId.startsWith('vpce-');
  return (
    routeDestination(route) !== undefined &&
    route.Origin !== 'CreateRouteTable' &&
    route.Origin !== 'EnableVgwRoutePropagation' &&
    route.GatewayId !== 'local' &&
    !isGatewayEndpointManaged
  );
}

async function enumerateRouteTableChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const routeTableId = parent.physicalId;
  if (!routeTableId) return [];

  const declaredCidrs: string[] = [];
  let hasUnresolvedDeclaredRoute = false;
  for (const r of desired.resources) {
    if (
      r.resourceType !== 'AWS::EC2::Route' ||
      !parentRefMatches(r.declared.RouteTableId, routeTableId)
    ) {
      continue;
    }
    const cidr =
      r.declared.DestinationCidrBlock ??
      r.declared.DestinationIpv6CidrBlock ??
      r.declared.DestinationPrefixListId;
    if (typeof cidr === 'string') {
      declaredCidrs.push(cidr);
    } else if (cidr === UNRESOLVED || hasUnresolved(cidr)) {
      hasUnresolvedDeclaredRoute = true;
    }
  }

  const client = new EC2Client({ region, ...READ_RETRY });
  const routes = await describeRouteTable(client, routeTableId);
  const liveRoutes = routes
    .filter(isEnumerableRoute)
    .map((route) => ({ cidr: routeDestination(route) as string }));

  return diffRouteTableChildren({
    routeTableId,
    declaredCidrs,
    liveRoutes,
    hasUnresolvedDeclaredRoute,
  });
}

export interface EcsClusterChildInput {
  cluster: string;
  declaredServiceArns: string[];
  liveServices: { arn: string; label?: string | undefined }[];
}

export function diffEcsClusterChildren(input: EcsClusterChildInput): AddedChild[] {
  const { cluster, declaredServiceArns, liveServices } = input;
  const declared = new Set(declaredServiceArns);
  const added: AddedChild[] = [];
  for (const svc of liveServices) {
    if (declared.has(svc.arn)) continue;
    added.push({
      resourceType: 'AWS::ECS::Service',
      identifier: `${svc.arn}|${cluster}`,
      label: svc.label ?? svc.arn,
      live: { ServiceArn: svc.arn },
    });
  }
  return added;
}

async function pageServices(client: ECSClient, cluster: string): Promise<string[]> {
  const out: string[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(new ListServicesCommand({ cluster, nextToken: next }));
    for (const arn of res.serviceArns ?? []) {
      if (typeof arn === 'string') out.push(arn);
    }
    next = res.nextToken;
  } while (next);
  return out;
}

async function enumerateEcsClusterChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const cluster = parent.physicalId;
  if (!cluster) return [];

  const clusterArnRaw = desired.ctx.liveAttrs[parent.logicalId]?.Arn;
  const clusterArn = typeof clusterArnRaw === 'string' ? clusterArnRaw : undefined;

  const declaredServiceArns: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::ECS::Service' || !r.physicalId) continue;
    const decl = r.declared.Cluster;
    if (parentRefMatches(decl, cluster, clusterArn)) {
      declaredServiceArns.push(r.physicalId);
    }
  }

  const client = new ECSClient({ region, ...READ_RETRY });
  const arns = await pageServices(client, cluster);
  const liveServices = arns.map((arn) => ({ arn, label: arn.split('/').pop() }));

  return diffEcsClusterChildren({ cluster, declaredServiceArns, liveServices });
}

export interface KmsKeyChildInput {
  declaredAliasNames: string[];
  liveAliases: { name: string; label?: string | undefined }[];
}

export function diffKmsKeyChildren(input: KmsKeyChildInput): AddedChild[] {
  const declared = new Set(input.declaredAliasNames);
  const added: AddedChild[] = [];
  for (const alias of input.liveAliases) {
    if (declared.has(alias.name)) continue;
    added.push({
      resourceType: 'AWS::KMS::Alias',
      identifier: alias.name,
      label: alias.label ?? alias.name,
      live: { AliasName: alias.name },
    });
  }
  return added;
}

async function pageAliases(client: KMSClient, keyId: string): Promise<AliasListEntry[]> {
  const out: AliasListEntry[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(new ListAliasesCommand({ KeyId: keyId, Marker: marker }));
    out.push(...(res.Aliases ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

export async function enumerateKmsKeyChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const keyId = parent.physicalId;
  if (!keyId) return [];

  const keyArnRaw = desired.ctx.liveAttrs[parent.logicalId]?.Arn;
  const keyArn = typeof keyArnRaw === 'string' ? keyArnRaw : undefined;
  const declaredAliasNames: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::KMS::Alias') continue;
    const target = r.declared.TargetKeyId;
    if (!parentRefMatches(target, keyId, keyArn)) continue;
    const name = typeof r.declared.AliasName === 'string' ? r.declared.AliasName : r.physicalId;
    if (name) declaredAliasNames.push(name);
  }

  const client = new KMSClient({ region, ...READ_RETRY });
  const aliases = await pageAliases(client, keyId);
  const liveAliases = aliases
    .filter((a): a is AliasListEntry & { AliasName: string } => typeof a.AliasName === 'string')
    .map((a) => ({ name: a.AliasName }));

  const grants = await pageGrants(client, keyId);
  const liveGrants = grants
    .filter((g): g is GrantListEntry & { GrantId: string } => typeof g.GrantId === 'string')
    .map((g) => ({
      grantId: g.GrantId,
      name: g.Name,
      granteePrincipal: g.GranteePrincipal,
      retiringPrincipal: g.RetiringPrincipal,
      operations: g.Operations,
    }));

  return diffKmsKeyChildren({ declaredAliasNames, liveAliases }).concat(
    diffKmsKeyGrants({ liveGrants })
  );
}

// Synthetic type: CFn/CC have no KMS grant resource; revert uses RevokeGrant.

export function isAwsServicePrincipal(principal: string | undefined): boolean {
  if (typeof principal !== 'string' || principal.startsWith('arn:')) return false;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.amazonaws\.com$/.test(principal);
}

export interface KmsKeyGrantInput {
  liveGrants: {
    grantId: string;
    name?: string | undefined;
    granteePrincipal?: string | undefined;
    retiringPrincipal?: string | undefined;
    operations?: string[] | undefined;
  }[];
}

export function diffKmsKeyGrants(input: KmsKeyGrantInput): AddedChild[] {
  const added: AddedChild[] = [];
  for (const g of input.liveGrants) {
    // AWS services auto-create grants for declared resources; revoking them breaks the service.
    if (isAwsServicePrincipal(g.granteePrincipal) || isAwsServicePrincipal(g.retiringPrincipal)) {
      continue;
    }
    added.push({
      resourceType: 'AWS::KMS::Grant',
      identifier: g.grantId,
      siblingLookupId: g.grantId,
      label: g.name ? `grant ${g.name} (${g.grantId.slice(0, 12)}…)` : `grant ${g.grantId}`,
      live: {
        GrantId: g.grantId,
        ...(g.name !== undefined ? { GrantName: g.name } : {}),
        ...(g.granteePrincipal !== undefined ? { GranteePrincipal: g.granteePrincipal } : {}),
        ...(g.retiringPrincipal !== undefined ? { RetiringPrincipal: g.retiringPrincipal } : {}),
        ...(g.operations !== undefined ? { Operations: g.operations } : {}),
      },
    });
  }
  return added;
}

async function pageGrants(client: KMSClient, keyId: string): Promise<GrantListEntry[]> {
  const out: GrantListEntry[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(new ListGrantsCommand({ KeyId: keyId, Marker: marker }));
    out.push(...(res.Grants ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

export interface AppConfigApplicationChildInput {
  applicationId: string;
  declaredEnvironmentIds: string[];
  liveEnvironments: { id: string; label?: string | undefined }[];
}

export function diffAppConfigApplicationChildren(
  input: AppConfigApplicationChildInput
): AddedChild[] {
  const { applicationId, declaredEnvironmentIds, liveEnvironments } = input;
  const declared = new Set(declaredEnvironmentIds);
  const added: AddedChild[] = [];
  for (const e of liveEnvironments) {
    if (declared.has(e.id)) continue;
    added.push({
      resourceType: 'AWS::AppConfig::Environment',
      identifier: `${applicationId}|${e.id}`,
      label: e.label ?? e.id,
      live: { EnvironmentId: e.id, ApplicationId: applicationId },
    });
  }
  return added;
}

async function pageAppConfigEnvironments(
  client: AppConfigClient,
  applicationId: string
): Promise<AppConfigEnvironment[]> {
  const out: AppConfigEnvironment[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListEnvironmentsCommand({ ApplicationId: applicationId, NextToken: next })
    );
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

export interface AppConfigProfilesInput {
  applicationId: string;
  declaredProfileIds: string[];
  liveProfiles: { id: string; label?: string | undefined }[];
}

export function diffAppConfigProfiles(input: AppConfigProfilesInput): AddedChild[] {
  const { applicationId, declaredProfileIds, liveProfiles } = input;
  const declared = new Set(declaredProfileIds);
  const added: AddedChild[] = [];
  for (const p of liveProfiles) {
    if (declared.has(p.id)) continue;
    added.push({
      resourceType: 'AWS::AppConfig::ConfigurationProfile',
      identifier: `${applicationId}|${p.id}`,
      label: p.label ?? p.id,
      live: { ConfigurationProfileId: p.id, ApplicationId: applicationId },
    });
  }
  return added;
}

async function pageAppConfigProfiles(
  client: AppConfigClient,
  applicationId: string
): Promise<AppConfigConfigurationProfile[]> {
  const out: AppConfigConfigurationProfile[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new ListConfigurationProfilesCommand({ ApplicationId: applicationId, NextToken: next })
    );
    out.push(...(res.Items ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function enumerateAppConfigApplicationChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const applicationId = parent.physicalId;
  if (!applicationId) return [];

  const declaredEnvironmentIds: string[] = [];
  const declaredProfileIds: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::AppConfig::Environment' &&
      parentRefMatches(r.declared.ApplicationId, applicationId) &&
      r.physicalId
    ) {
      declaredEnvironmentIds.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::AppConfig::ConfigurationProfile' &&
      parentRefMatches(r.declared.ApplicationId, applicationId) &&
      r.physicalId
    ) {
      declaredProfileIds.push(r.physicalId);
    }
  }

  const client = new AppConfigClient({ region, ...READ_RETRY });

  const environments = await pageAppConfigEnvironments(client, applicationId);
  const liveEnvironments = environments
    .filter((e): e is AppConfigEnvironment & { Id: string } => typeof e.Id === 'string')
    .map((e) => ({ id: e.Id, label: e.Name ?? e.Id }));
  const environmentAdded = diffAppConfigApplicationChildren({
    applicationId,
    declaredEnvironmentIds,
    liveEnvironments,
  });

  const profiles = await pageAppConfigProfiles(client, applicationId);
  const liveProfiles = profiles
    .filter((p): p is AppConfigConfigurationProfile & { Id: string } => typeof p.Id === 'string')
    .map((p) => ({ id: p.Id, label: p.Name ?? p.Id }));
  const profileAdded = diffAppConfigProfiles({
    applicationId,
    declaredProfileIds,
    liveProfiles,
  });

  return [...environmentAdded, ...profileAdded];
}

export interface EfsFileSystemChildInput {
  declaredMountTargetIds: string[];
  liveMountTargets: { id: string; label?: string | undefined }[];
}

export function diffEfsFileSystemChildren(input: EfsFileSystemChildInput): AddedChild[] {
  const declared = new Set(input.declaredMountTargetIds);
  const added: AddedChild[] = [];
  for (const mt of input.liveMountTargets) {
    if (declared.has(mt.id)) continue;
    added.push({
      resourceType: 'AWS::EFS::MountTarget',
      identifier: mt.id,
      label: mt.label ?? mt.id,
      live: { Id: mt.id },
    });
  }
  return added;
}

async function pageMountTargets(
  client: EFSClient,
  fileSystemId: string
): Promise<MountTargetDescription[]> {
  const out: MountTargetDescription[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new DescribeMountTargetsCommand({ FileSystemId: fileSystemId, Marker: marker })
    );
    out.push(...(res.MountTargets ?? []));
    marker = res.NextMarker;
  } while (marker);
  return out;
}

async function enumerateEfsFileSystemChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const fileSystemId = parent.physicalId;
  if (!fileSystemId) return [];

  const declaredMountTargetIds: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::EFS::MountTarget' &&
      parentRefMatches(r.declared.FileSystemId, fileSystemId) &&
      r.physicalId
    ) {
      declaredMountTargetIds.push(r.physicalId);
    }
  }

  const client = new EFSClient({ region, ...READ_RETRY });
  const mountTargets = await pageMountTargets(client, fileSystemId);
  const liveMountTargets = mountTargets
    .filter(
      (mt): mt is MountTargetDescription & { MountTargetId: string } =>
        typeof mt.MountTargetId === 'string'
    )
    .map((mt) => ({
      id: mt.MountTargetId,
      label: mt.SubnetId ? `${mt.MountTargetId} (${mt.SubnetId})` : mt.MountTargetId,
    }));

  return diffEfsFileSystemChildren({ declaredMountTargetIds, liveMountTargets });
}

export interface RdsClusterChildInput {
  clusterId: string;
  declaredInstanceIds: string[];
  liveInstances: { id: string; label?: string | undefined }[];
  // Membership alone cannot spot out-of-band instances; Multi-AZ clusters create members named
  // `<clusterId>-instance-<N>`.
  clusterMemberIds: string[];
}

function isImplicitClusterMemberName(clusterId: string, instanceId: string): boolean {
  const escaped = clusterId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${escaped}-instance-\\d+$`).test(instanceId);
}

export function diffRdsClusterChildren(input: RdsClusterChildInput): AddedChild[] {
  const declared = new Set(input.declaredInstanceIds);
  const clusterMembers = new Set(input.clusterMemberIds);
  const added: AddedChild[] = [];
  for (const i of input.liveInstances) {
    if (
      declared.has(i.id) ||
      (clusterMembers.has(i.id) && isImplicitClusterMemberName(input.clusterId, i.id))
    )
      continue;
    added.push({
      resourceType: 'AWS::RDS::DBInstance',
      identifier: i.id,
      label: i.label ?? i.id,
      live: { DBInstanceIdentifier: i.id },
    });
  }
  return added;
}

const AAS_MANAGED_READER_PREFIX = 'application-autoscaling-';
function isAasManagedReader(dbInstanceIdentifier: string): boolean {
  return dbInstanceIdentifier.startsWith(AAS_MANAGED_READER_PREFIX);
}

async function pageDbInstances(client: RDSClient, clusterId: string): Promise<RdsDBInstance[]> {
  const out: RdsDBInstance[] = [];
  let marker: string | undefined;
  do {
    const res = await client.send(
      new DescribeDBInstancesCommand({
        Filters: [{ Name: 'db-cluster-id', Values: [clusterId] }],
        Marker: marker,
      })
    );
    out.push(...(res.DBInstances ?? []));
    marker = res.Marker;
  } while (marker);
  return out;
}

async function describeClusterMemberIds(client: RDSClient, clusterId: string): Promise<string[]> {
  const res = await client.send(new DescribeDBClustersCommand({ DBClusterIdentifier: clusterId }));
  const cluster = res.DBClusters?.[0];
  return (cluster?.DBClusterMembers ?? [])
    .map((m) => m.DBInstanceIdentifier)
    .filter((id): id is string => typeof id === 'string');
}

export async function enumerateRdsClusterChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const clusterId = parent.physicalId;
  if (!clusterId) return [];

  const declaredInstanceIds: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::RDS::DBInstance' &&
      parentRefMatches(r.declared.DBClusterIdentifier, clusterId) &&
      r.physicalId
    ) {
      declaredInstanceIds.push(r.physicalId);
    }
  }

  const client = new RDSClient({ region, ...READ_RETRY });
  const [instances, clusterMemberIds] = await Promise.all([
    pageDbInstances(client, clusterId),
    describeClusterMemberIds(client, clusterId),
  ]);
  const liveInstances = instances
    .filter(
      (i): i is RdsDBInstance & { DBInstanceIdentifier: string } =>
        typeof i.DBInstanceIdentifier === 'string' &&
        // Aurora Auto Scaling owns `application-autoscaling-*` readers; they churn and must not be
        // flagged or deleted.
        !isAasManagedReader(i.DBInstanceIdentifier)
    )
    .map((i) => ({ id: i.DBInstanceIdentifier, label: i.DBInstanceIdentifier }));

  return diffRdsClusterChildren({
    clusterId,
    declaredInstanceIds,
    liveInstances,
    clusterMemberIds,
  });
}

const canonRoute53Name = (s: string): string => s.replace(/\.$/, '').toLowerCase();

// Route53 returns special characters as octal escapes (`*` is `\052`).
export const unescapeRoute53Name = (s: string): string =>
  s.replace(/\\(\d{3})/g, (_m, oct: string) => String.fromCharCode(Number.parseInt(oct, 8)));

// CFn physical id of a RecordSet is the bare record name (no trailing dot, case preserved).
export const route53RecordSetCfnPhysicalId = (liveName: string): string =>
  unescapeRoute53Name(liveName).replace(/\.$/, '');

// ACM writes validation CNAMEs outside any stack. Do not fold SES DKIM records: a rogue one
// enables mail spoofing.
const ACM_VALIDATION_TARGET = /\.acm-validations\.aws\.?$/i;
const isAcmValidationRecord = (
  type: string,
  live: Record<string, unknown> | undefined
): boolean => {
  if (type !== 'CNAME') return false;
  const values = live?.ResourceRecords;
  return (
    Array.isArray(values) &&
    values.length === 1 &&
    typeof values[0] === 'string' &&
    ACM_VALIDATION_TARGET.test(values[0])
  );
};
const route53RecordKey = (name: string, type: string, setIdentifier?: string): string =>
  `${canonRoute53Name(name)}|${type.toUpperCase()}${setIdentifier !== undefined ? `|${setIdentifier}` : ''}`;

// Not a CC identifier (RecordSet is NON_PROVISIONABLE); the SDK deleter matches on this exact
// construction.
export const route53RecordSetIdentifier = (
  hostedZoneId: string,
  name: string,
  type: string,
  setIdentifier?: string
): string =>
  `${hostedZoneId}_${name}_${type.toUpperCase()}` +
  (setIdentifier !== undefined ? `_${setIdentifier}` : '');

export interface Route53HostedZoneChildInput {
  hostedZoneId: string;
  zoneApex?: string | undefined;
  declaredRecords: { name: string; type: string; setIdentifier?: string | undefined }[];
  liveRecords: {
    name: string;
    type: string;
    setIdentifier?: string | undefined;
    live?: Record<string, unknown> | undefined;
  }[];
}

export function diffRoute53HostedZoneChildren(input: Route53HostedZoneChildInput): AddedChild[] {
  const { hostedZoneId, zoneApex, declaredRecords, liveRecords } = input;
  const declared = new Set(
    declaredRecords.map((r) => route53RecordKey(r.name, r.type, r.setIdentifier))
  );
  const soaName = liveRecords.find((r) => r.type.toUpperCase() === 'SOA')?.name;
  const apex =
    zoneApex !== undefined
      ? canonRoute53Name(zoneApex)
      : soaName !== undefined
        ? canonRoute53Name(soaName)
        : undefined;

  const added: AddedChild[] = [];
  for (const r of liveRecords) {
    const type = r.type.toUpperCase();
    const name = canonRoute53Name(r.name);
    if (type === 'SOA') continue;
    if (type === 'NS' && apex !== undefined && name === apex) continue;
    if (isAcmValidationRecord(type, r.live)) continue;
    if (declared.has(route53RecordKey(r.name, r.type, r.setIdentifier))) continue;
    const identifier = route53RecordSetIdentifier(hostedZoneId, r.name, type, r.setIdentifier);
    added.push({
      resourceType: 'AWS::Route53::RecordSet',
      identifier,
      label: `${type} ${name}`,
      live: r.live ?? { Name: r.name, Type: r.type },
      siblingLookupId: route53RecordSetCfnPhysicalId(r.name),
      crossRegionSibling: true,
    });
  }
  return added;
}

export async function pageResourceRecordSets(
  client: Route53Client,
  hostedZoneId: string
): Promise<ResourceRecordSet[]> {
  const out: ResourceRecordSet[] = [];
  let startName: string | undefined;
  let startType: ResourceRecordSet['Type'] | undefined;
  let startId: string | undefined;
  for (;;) {
    const res = await client.send(
      new ListResourceRecordSetsCommand({
        HostedZoneId: hostedZoneId,
        StartRecordName: startName,
        StartRecordType: startType,
        ...(startId !== undefined && { StartRecordIdentifier: startId }),
      })
    );
    out.push(...(res.ResourceRecordSets ?? []));
    if (!res.IsTruncated) break;
    startName = res.NextRecordName;
    startType = res.NextRecordType;
    startId = res.NextRecordIdentifier;
  }
  return out;
}

function route53ZoneRefMatches(
  declared: Record<string, unknown>,
  hostedZoneId: string,
  zoneApex: string | undefined
): boolean {
  if (
    declared.HostedZoneId !== undefined &&
    parentRefMatches(declared.HostedZoneId, hostedZoneId)
  ) {
    return true;
  }
  const hzName = declared.HostedZoneName;
  if (hzName === undefined) return false;
  if (hzName === UNRESOLVED || hasUnresolved(hzName)) return true;
  return (
    typeof hzName === 'string' &&
    zoneApex !== undefined &&
    canonRoute53Name(hzName) === canonRoute53Name(zoneApex)
  );
}

// RecordSetGroup members count as declared; the zone ref is on the group or the member.
export function collectDeclaredRoute53Records(
  resources: readonly { resourceType: string; declared: Record<string, unknown> }[],
  hostedZoneId: string,
  zoneApex: string | undefined
): { name: string; type: string; setIdentifier?: string | undefined }[] {
  const declaredRecords: { name: string; type: string; setIdentifier?: string | undefined }[] = [];
  const pushDeclared = (rec: Record<string, unknown>) => {
    const name = typeof rec.Name === 'string' ? rec.Name : undefined;
    const type = typeof rec.Type === 'string' ? rec.Type : undefined;
    if (name && type) {
      declaredRecords.push({
        name,
        type,
        setIdentifier: typeof rec.SetIdentifier === 'string' ? rec.SetIdentifier : undefined,
      });
    }
  };
  for (const r of resources) {
    if (r.resourceType === 'AWS::Route53::RecordSet') {
      if (!route53ZoneRefMatches(r.declared, hostedZoneId, zoneApex)) continue;
      pushDeclared(r.declared);
    } else if (r.resourceType === 'AWS::Route53::RecordSetGroup') {
      const groupMatches = route53ZoneRefMatches(r.declared, hostedZoneId, zoneApex);
      const sets = Array.isArray(r.declared.RecordSets) ? r.declared.RecordSets : [];
      for (const rs of sets) {
        if (!rs || typeof rs !== 'object') continue;
        const rec = rs as Record<string, unknown>;
        if (!groupMatches && !route53ZoneRefMatches(rec, hostedZoneId, zoneApex)) continue;
        pushDeclared(rec);
      }
    }
  }
  return declaredRecords;
}

export async function enumerateRoute53HostedZoneChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const hostedZoneId = parent.physicalId;
  if (!hostedZoneId) return [];

  const zoneApex = typeof parent.declared.Name === 'string' ? parent.declared.Name : undefined;

  const declaredRecords = collectDeclaredRoute53Records(desired.resources, hostedZoneId, zoneApex);

  const client = new Route53Client({ region, ...READ_RETRY });
  const records = await pageResourceRecordSets(client, hostedZoneId);
  const liveRecords = records
    .filter(
      (r): r is ResourceRecordSet & { Name: string; Type: string } =>
        typeof r.Name === 'string' && typeof r.Type === 'string'
    )
    .map((r) => {
      const live: Record<string, unknown> = { Name: r.Name, Type: r.Type };
      if (r.TTL !== undefined) live.TTL = String(r.TTL);
      const values = r.ResourceRecords?.map((rr) => rr.Value).filter((v): v is string => !!v);
      if (values && values.length > 0) live.ResourceRecords = values;
      if (r.AliasTarget) live.AliasTarget = r.AliasTarget;
      return { name: r.Name, type: r.Type, setIdentifier: r.SetIdentifier, live };
    });

  return diffRoute53HostedZoneChildren({ hostedZoneId, zoneApex, declaredRecords, liveRecords });
}

// CC identifier order: ScheduledAction is name|ASG, LifecycleHook is ASG|name.
export interface AsgScheduledActionChildInput {
  asgName: string;
  declaredActionNames: string[];
  liveActions: { name: string; label?: string | undefined }[];
}

export function diffAsgScheduledActionChildren(input: AsgScheduledActionChildInput): AddedChild[] {
  const { asgName, declaredActionNames, liveActions } = input;
  const declared = new Set(declaredActionNames);
  const added: AddedChild[] = [];
  for (const a of liveActions) {
    if (declared.has(a.name)) continue;
    added.push({
      resourceType: 'AWS::AutoScaling::ScheduledAction',
      identifier: `${a.name}|${asgName}`,
      label: a.label ?? a.name,
      live: { ScheduledActionName: a.name, AutoScalingGroupName: asgName },
    });
  }
  return added;
}

export interface AsgLifecycleHookChildInput {
  asgName: string;
  declaredHookNames: string[];
  liveHooks: { name: string; label?: string | undefined }[];
}

export function diffAsgLifecycleHookChildren(input: AsgLifecycleHookChildInput): AddedChild[] {
  const { asgName, declaredHookNames, liveHooks } = input;
  const declared = new Set(declaredHookNames);
  const added: AddedChild[] = [];
  for (const h of liveHooks) {
    if (declared.has(h.name)) continue;
    added.push({
      resourceType: 'AWS::AutoScaling::LifecycleHook',
      identifier: `${asgName}|${h.name}`,
      label: h.label ?? h.name,
      live: { LifecycleHookName: h.name, AutoScalingGroupName: asgName },
    });
  }
  return added;
}

async function pageScheduledActions(
  client: AutoScalingClient,
  asgName: string
): Promise<AsgScheduledUpdateGroupAction[]> {
  const out: AsgScheduledUpdateGroupAction[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeScheduledActionsCommand({ AutoScalingGroupName: asgName, NextToken: next })
    );
    out.push(...(res.ScheduledUpdateGroupActions ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function describeLifecycleHooks(
  client: AutoScalingClient,
  asgName: string
): Promise<AsgLifecycleHook[]> {
  const res = await client.send(
    new DescribeLifecycleHooksCommand({ AutoScalingGroupName: asgName })
  );
  return res.LifecycleHooks ?? [];
}

async function enumerateAutoScalingGroupChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const asgName = parent.physicalId;
  if (!asgName) return [];

  const declaredActionNames: string[] = [];
  const declaredHookNames: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType === 'AWS::AutoScaling::ScheduledAction' &&
      parentRefMatches(r.declared.AutoScalingGroupName, asgName) &&
      r.physicalId
    ) {
      declaredActionNames.push(r.physicalId);
    } else if (
      r.resourceType === 'AWS::AutoScaling::LifecycleHook' &&
      parentRefMatches(r.declared.AutoScalingGroupName, asgName)
    ) {
      const name =
        typeof r.declared.LifecycleHookName === 'string'
          ? r.declared.LifecycleHookName
          : r.physicalId;
      if (name) declaredHookNames.push(name);
    }
  }

  const client = new AutoScalingClient({ region, ...READ_RETRY });

  const actions = await pageScheduledActions(client, asgName);
  const liveActions = actions
    .filter(
      (a): a is AsgScheduledUpdateGroupAction & { ScheduledActionName: string } =>
        typeof a.ScheduledActionName === 'string'
    )
    .map((a) => ({
      name: a.ScheduledActionName,
      label: a.Recurrence ? `${a.ScheduledActionName} (${a.Recurrence})` : a.ScheduledActionName,
    }));

  const hooks = await describeLifecycleHooks(client, asgName);
  const liveHooks = hooks
    .filter(
      (h): h is AsgLifecycleHook & { LifecycleHookName: string } =>
        typeof h.LifecycleHookName === 'string'
    )
    .map((h) => ({
      name: h.LifecycleHookName,
      label: h.LifecycleTransition
        ? `${h.LifecycleHookName} (${h.LifecycleTransition})`
        : h.LifecycleHookName,
    }));

  return [
    ...diffAsgScheduledActionChildren({ asgName, declaredActionNames, liveActions }),
    ...diffAsgLifecycleHookChildren({ asgName, declaredHookNames, liveHooks }),
  ];
}

export interface GlueDatabaseChildInput {
  databaseName: string;
  declaredTableNames: string[];
  liveTables: {
    name: string;
    label?: string | undefined;
    sourceDatabaseName?: string | undefined;
  }[];
}

export function diffGlueDatabaseChildren(input: GlueDatabaseChildInput): AddedChild[] {
  const { databaseName, declaredTableNames, liveTables } = input;
  const declared = new Set(declaredTableNames);
  const added: AddedChild[] = [];
  for (const t of liveTables) {
    if (declared.has(t.name)) continue;
    // A resource-link database echoes the target's tables; flagging them would offer to delete the
    // real table.
    if (t.sourceDatabaseName !== undefined && t.sourceDatabaseName !== databaseName) continue;
    added.push({
      resourceType: 'AWS::Glue::Table',
      identifier: `${databaseName}|${t.name}`,
      label: t.label ?? t.name,
      live: { DatabaseName: databaseName, TableInput: { Name: t.name } },
    });
  }
  return added;
}

async function pageGlueTables(
  client: GlueClient,
  databaseName: string,
  catalogId: string | undefined
): Promise<GlueTable[]> {
  const out: GlueTable[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new GetTablesCommand({
        DatabaseName: databaseName,
        NextToken: next,
        ...(catalogId !== undefined && { CatalogId: catalogId }),
      })
    );
    out.push(...(res.TableList ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function enumerateGlueDatabaseChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const databaseName = parent.physicalId;
  if (!databaseName) return [];

  const dbInput = parent.declared.DatabaseInput as
    | { TargetDatabase?: unknown; FederatedDatabase?: unknown }
    | undefined;
  if (dbInput?.TargetDatabase !== undefined || dbInput?.FederatedDatabase !== undefined) return [];

  // Resource-link and federated databases have no tables of their own; GetTables on a link proxies
  // to the target.
  const declaredTableNames: string[] = [];
  for (const r of desired.resources) {
    if (
      r.resourceType !== 'AWS::Glue::Table' ||
      !parentRefMatches(r.declared.DatabaseName, databaseName)
    ) {
      continue;
    }
    const tableInput = r.declared.TableInput as { Name?: unknown } | undefined;
    const name =
      typeof tableInput?.Name === 'string' ? tableInput.Name : r.physicalId?.split('|').pop();
    if (name) declaredTableNames.push(name);
  }

  const catalogId =
    typeof parent.declared.CatalogId === 'string' ? parent.declared.CatalogId : undefined;

  const client = new GlueClient({ region, ...READ_RETRY });
  const tables = await pageGlueTables(client, databaseName, catalogId);
  const liveTables = tables
    .filter((t): t is GlueTable & { Name: string } => typeof t.Name === 'string')
    .map((t) => ({
      name: t.Name,
      label: t.TableType ? `${t.Name} (${t.TableType})` : t.Name,
      sourceDatabaseName: t.DatabaseName,
    }));

  return diffGlueDatabaseChildren({ databaseName, declaredTableNames, liveTables });
}

// Deleted TGW attachments and route tables linger in describe output.
const TGW_GONE_STATES = new Set(['deleted', 'deleting', 'failed']);

export interface TransitGatewayAttachmentChildInput {
  declaredAttachmentIds: string[];
  liveAttachments: {
    id: string;
    resourceType?: string | undefined;
    state?: string | undefined;
    label?: string | undefined;
  }[];
}

export function diffTransitGatewayAttachmentChildren(
  input: TransitGatewayAttachmentChildInput
): AddedChild[] {
  const declared = new Set(input.declaredAttachmentIds);
  const added: AddedChild[] = [];
  for (const a of input.liveAttachments) {
    if (a.resourceType !== 'vpc') continue;
    if (a.state !== undefined && TGW_GONE_STATES.has(a.state)) continue;
    if (declared.has(a.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::TransitGatewayAttachment',
      identifier: a.id,
      label: a.label ?? a.id,
      live: { Id: a.id },
    });
  }
  return added;
}

export interface TransitGatewayRouteTableChildInput {
  declaredRouteTableIds: string[];
  liveRouteTables: {
    id: string;
    isDefaultAssociation?: boolean | undefined;
    isDefaultPropagation?: boolean | undefined;
    state?: string | undefined;
    label?: string | undefined;
  }[];
}

export function diffTransitGatewayRouteTableChildren(
  input: TransitGatewayRouteTableChildInput
): AddedChild[] {
  const declared = new Set(input.declaredRouteTableIds);
  const added: AddedChild[] = [];
  for (const rt of input.liveRouteTables) {
    // The TGW's auto-created default route table is not an out-of-band add.
    if (rt.isDefaultAssociation === true || rt.isDefaultPropagation === true) continue;
    if (rt.state !== undefined && TGW_GONE_STATES.has(rt.state)) continue;
    if (declared.has(rt.id)) continue;
    added.push({
      resourceType: 'AWS::EC2::TransitGatewayRouteTable',
      identifier: rt.id,
      label: rt.label ?? rt.id,
      live: { TransitGatewayRouteTableId: rt.id },
    });
  }
  return added;
}

async function pageTransitGatewayAttachments(
  client: EC2Client,
  tgwId: string
): Promise<Ec2TransitGatewayAttachment[]> {
  const out: Ec2TransitGatewayAttachment[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeTransitGatewayAttachmentsCommand({
        Filters: [{ Name: 'transit-gateway-id', Values: [tgwId] }],
        NextToken: next,
      })
    );
    out.push(...(res.TransitGatewayAttachments ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function pageTransitGatewayRouteTables(
  client: EC2Client,
  tgwId: string
): Promise<Ec2TransitGatewayRouteTable[]> {
  const out: Ec2TransitGatewayRouteTable[] = [];
  let next: string | undefined;
  do {
    const res = await client.send(
      new DescribeTransitGatewayRouteTablesCommand({
        Filters: [{ Name: 'transit-gateway-id', Values: [tgwId] }],
        NextToken: next,
      })
    );
    out.push(...(res.TransitGatewayRouteTables ?? []));
    next = res.NextToken;
  } while (next);
  return out;
}

async function enumerateTransitGatewayChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const tgwId = parent.physicalId;
  if (!tgwId) return [];

  const declaredAttachmentIds: string[] = [];
  const declaredRouteTableIds: string[] = [];
  for (const r of desired.resources) {
    if (!parentRefMatches(r.declared.TransitGatewayId, tgwId) || !r.physicalId) continue;
    if (
      r.resourceType === 'AWS::EC2::TransitGatewayAttachment' ||
      r.resourceType === 'AWS::EC2::TransitGatewayVpcAttachment'
    ) {
      declaredAttachmentIds.push(r.physicalId);
    } else if (r.resourceType === 'AWS::EC2::TransitGatewayRouteTable') {
      declaredRouteTableIds.push(r.physicalId);
    }
  }

  const client = new EC2Client({ region, ...READ_RETRY });

  const attachments = await pageTransitGatewayAttachments(client, tgwId);
  const liveAttachments = attachments
    .filter(
      (a): a is Ec2TransitGatewayAttachment & { TransitGatewayAttachmentId: string } =>
        typeof a.TransitGatewayAttachmentId === 'string'
    )
    .map((a) => ({
      id: a.TransitGatewayAttachmentId,
      resourceType: a.ResourceType as string | undefined,
      state: a.State as string | undefined,
      label: a.ResourceId
        ? `${a.TransitGatewayAttachmentId} (${a.ResourceType ?? '?'} ${a.ResourceId})`
        : a.TransitGatewayAttachmentId,
    }));

  const routeTables = await pageTransitGatewayRouteTables(client, tgwId);
  const liveRouteTables = routeTables
    .filter(
      (rt): rt is Ec2TransitGatewayRouteTable & { TransitGatewayRouteTableId: string } =>
        typeof rt.TransitGatewayRouteTableId === 'string'
    )
    .map((rt) => ({
      id: rt.TransitGatewayRouteTableId,
      isDefaultAssociation: rt.DefaultAssociationRouteTable,
      isDefaultPropagation: rt.DefaultPropagationRouteTable,
      state: rt.State as string | undefined,
      label: rt.TransitGatewayRouteTableId,
    }));

  return [
    ...diffTransitGatewayAttachmentChildren({ declaredAttachmentIds, liveAttachments }),
    ...diffTransitGatewayRouteTableChildren({ declaredRouteTableIds, liveRouteTables }),
  ];
}

export interface GuardDutyDetectorChildInput {
  detectorId: string;
  declaredFilterNames: string[];
  declaredIpSetIds: string[];
  declaredThreatIntelSetIds: string[];
  declaredThreatEntitySetIds: string[];
  declaredTrustedEntitySetIds: string[];
  declaredPublishingDestinationIds: string[];
  liveFilterNames: string[];
  liveIpSetIds: string[];
  liveThreatIntelSetIds: string[];
  liveThreatEntitySetIds: string[];
  liveTrustedEntitySetIds: string[];
  livePublishingDestinations: { id: string; destinationType?: string | undefined }[];
}

export function diffGuardDutyDetectorChildren(input: GuardDutyDetectorChildInput): AddedChild[] {
  const d = input.detectorId;
  const added: AddedChild[] = [];
  const declaredFilters = new Set(input.declaredFilterNames);
  for (const name of input.liveFilterNames) {
    if (declaredFilters.has(name)) continue;
    added.push({
      resourceType: 'AWS::GuardDuty::Filter',
      identifier: `${d}|${name}`,
      label: name,
      live: { DetectorId: d, Name: name },
      siblingLookupId: name,
    });
  }
  const childFirstSet = (resourceType: string, declaredIds: string[], liveIds: string[]): void => {
    const declared = new Set(declaredIds);
    for (const id of liveIds) {
      if (declared.has(id)) continue;
      added.push({
        resourceType,
        identifier: `${id}|${d}`,
        label: id,
        live: { DetectorId: d, Id: id },
        siblingLookupId: id,
      });
    }
  };
  childFirstSet('AWS::GuardDuty::IPSet', input.declaredIpSetIds, input.liveIpSetIds);
  childFirstSet(
    'AWS::GuardDuty::ThreatIntelSet',
    input.declaredThreatIntelSetIds,
    input.liveThreatIntelSetIds
  );
  childFirstSet(
    'AWS::GuardDuty::ThreatEntitySet',
    input.declaredThreatEntitySetIds,
    input.liveThreatEntitySetIds
  );
  childFirstSet(
    'AWS::GuardDuty::TrustedEntitySet',
    input.declaredTrustedEntitySetIds,
    input.liveTrustedEntitySetIds
  );
  const declaredDests = new Set(input.declaredPublishingDestinationIds);
  for (const dest of input.livePublishingDestinations) {
    if (declaredDests.has(dest.id)) continue;
    added.push({
      resourceType: 'AWS::GuardDuty::PublishingDestination',
      identifier: `${d}|${dest.id}`,
      label: dest.destinationType ? `${dest.id} (${dest.destinationType})` : dest.id,
      live: { DetectorId: d, Id: dest.id },
      siblingLookupId: dest.id,
    });
  }
  return added;
}

async function pageGuardDutyIds(
  send: (
    nextToken: string | undefined
  ) => Promise<{ ids: string[] | undefined; nextToken: string | undefined }>
): Promise<string[]> {
  const out: string[] = [];
  let token: string | undefined;
  do {
    const r = await send(token);
    out.push(...(r.ids ?? []));
    token = r.nextToken;
  } while (token);
  return out;
}

async function enumerateGuardDutyDetectorChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const detectorId = parent.physicalId;
  if (!detectorId) return [];

  // A declared child with an unresolved DetectorId counts as declared for every detector.
  const declaredOf = (type: string, nameProp?: string): string[] => {
    const out: string[] = [];
    for (const r of desired.resources) {
      if (r.resourceType !== type) continue;
      const det = r.declared.DetectorId;
      if (typeof det === 'string' && det.length > 0 && !parentRefMatches(det, detectorId)) {
        continue;
      }
      const name =
        nameProp && typeof r.declared[nameProp] === 'string'
          ? (r.declared[nameProp] as string)
          : r.physicalId;
      if (name) out.push(name);
    }
    return out;
  };

  const client = new GuardDutyClient({ region, ...READ_RETRY });
  const liveFilterNames = await pageGuardDutyIds(async (t) => {
    const r = await client.send(new ListFiltersCommand({ DetectorId: detectorId, NextToken: t }));
    return { ids: r.FilterNames, nextToken: r.NextToken };
  });
  const liveIpSetIds = await pageGuardDutyIds(async (t) => {
    const r = await client.send(new ListIPSetsCommand({ DetectorId: detectorId, NextToken: t }));
    return { ids: r.IpSetIds, nextToken: r.NextToken };
  });
  const liveThreatIntelSetIds = await pageGuardDutyIds(async (t) => {
    const r = await client.send(
      new ListThreatIntelSetsCommand({ DetectorId: detectorId, NextToken: t })
    );
    return { ids: r.ThreatIntelSetIds, nextToken: r.NextToken };
  });
  const liveThreatEntitySetIds = await pageGuardDutyIds(async (t) => {
    const r = await client.send(
      new ListThreatEntitySetsCommand({ DetectorId: detectorId, NextToken: t })
    );
    return { ids: r.ThreatEntitySetIds, nextToken: r.NextToken };
  });
  const liveTrustedEntitySetIds = await pageGuardDutyIds(async (t) => {
    const r = await client.send(
      new ListTrustedEntitySetsCommand({ DetectorId: detectorId, NextToken: t })
    );
    return { ids: r.TrustedEntitySetIds, nextToken: r.NextToken };
  });
  const liveDests: GuardDutyDestination[] = [];
  let destToken: string | undefined;
  do {
    const r = await client.send(
      new ListPublishingDestinationsCommand({ DetectorId: detectorId, NextToken: destToken })
    );
    liveDests.push(...(r.Destinations ?? []));
    destToken = r.NextToken;
  } while (destToken);

  return diffGuardDutyDetectorChildren({
    detectorId,
    declaredFilterNames: declaredOf('AWS::GuardDuty::Filter', 'Name'),
    declaredIpSetIds: declaredOf('AWS::GuardDuty::IPSet'),
    declaredThreatIntelSetIds: declaredOf('AWS::GuardDuty::ThreatIntelSet'),
    declaredThreatEntitySetIds: declaredOf('AWS::GuardDuty::ThreatEntitySet'),
    declaredTrustedEntitySetIds: declaredOf('AWS::GuardDuty::TrustedEntitySet'),
    declaredPublishingDestinationIds: declaredOf('AWS::GuardDuty::PublishingDestination'),
    liveFilterNames,
    liveIpSetIds,
    liveThreatIntelSetIds,
    liveThreatEntitySetIds,
    liveTrustedEntitySetIds,
    livePublishingDestinations: liveDests
      .filter(
        (x): x is GuardDutyDestination & { DestinationId: string } =>
          typeof x.DestinationId === 'string'
      )
      .map((x) => ({ id: x.DestinationId, destinationType: x.DestinationType })),
  });
}

export interface MaintenanceWindowChildInput {
  windowId: string;
  declaredTargetIds: string[];
  declaredTaskIds: string[];
  liveTargets: { id: string; label?: string | undefined }[];
  liveTasks: { id: string; label?: string | undefined }[];
}

export function diffMaintenanceWindowChildren(input: MaintenanceWindowChildInput): AddedChild[] {
  const w = input.windowId;
  const added: AddedChild[] = [];
  const declaredTargets = new Set(input.declaredTargetIds);
  for (const t of input.liveTargets) {
    if (declaredTargets.has(t.id)) continue;
    added.push({
      resourceType: 'AWS::SSM::MaintenanceWindowTarget',
      identifier: `${w}|${t.id}`,
      label: t.label ?? t.id,
      live: { WindowId: w, Id: t.id },
      siblingLookupId: t.id,
    });
  }
  const declaredTasks = new Set(input.declaredTaskIds);
  for (const t of input.liveTasks) {
    if (declaredTasks.has(t.id)) continue;
    added.push({
      resourceType: 'AWS::SSM::MaintenanceWindowTask',
      identifier: `${w}|${t.id}`,
      label: t.label ?? t.id,
      live: { WindowId: w, Id: t.id },
      siblingLookupId: t.id,
    });
  }
  return added;
}

async function enumerateMaintenanceWindowChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const windowId = parent.physicalId;
  if (!windowId) return [];

  const declaredIdsOf = (type: string): string[] => {
    const out: string[] = [];
    for (const r of desired.resources) {
      if (r.resourceType !== type || !parentRefMatches(r.declared.WindowId, windowId)) continue;
      if (r.physicalId) out.push(r.physicalId);
    }
    return out;
  };

  const client = new SSMClient({ region, ...READ_RETRY });
  const liveTargets: SsmMaintenanceWindowTarget[] = [];
  let targetToken: string | undefined;
  do {
    const r = await client.send(
      new DescribeMaintenanceWindowTargetsCommand({ WindowId: windowId, NextToken: targetToken })
    );
    liveTargets.push(...(r.Targets ?? []));
    targetToken = r.NextToken;
  } while (targetToken);
  const liveTasks: SsmMaintenanceWindowTask[] = [];
  let taskToken: string | undefined;
  do {
    const r = await client.send(
      new DescribeMaintenanceWindowTasksCommand({ WindowId: windowId, NextToken: taskToken })
    );
    liveTasks.push(...(r.Tasks ?? []));
    taskToken = r.NextToken;
  } while (taskToken);

  return diffMaintenanceWindowChildren({
    windowId,
    declaredTargetIds: declaredIdsOf('AWS::SSM::MaintenanceWindowTarget'),
    declaredTaskIds: declaredIdsOf('AWS::SSM::MaintenanceWindowTask'),
    liveTargets: liveTargets
      .filter(
        (t): t is SsmMaintenanceWindowTarget & { WindowTargetId: string } =>
          typeof t.WindowTargetId === 'string'
      )
      .map((t) => ({ id: t.WindowTargetId, label: t.Name ?? t.WindowTargetId })),
    liveTasks: liveTasks
      .filter(
        (t): t is SsmMaintenanceWindowTask & { WindowTaskId: string } =>
          typeof t.WindowTaskId === 'string'
      )
      .map((t) => ({
        id: t.WindowTaskId,
        label: t.TaskArn ? `${t.WindowTaskId} (${t.Type ?? '?'} ${t.TaskArn})` : t.WindowTaskId,
      })),
  });
}

export interface ScalableTargetChildInput {
  serviceNamespace: string;
  resourceId: string;
  scalableDimension: string;
  // Match on PolicyName too: an unresolved physical id must not flag a declared policy.
  declaredPolicyArns: string[];
  declaredPolicyNames: string[];
  livePolicies: { arn: string; name?: string | undefined }[];
}

export function diffScalableTargetChildren(input: ScalableTargetChildInput): AddedChild[] {
  const declaredArns = new Set(input.declaredPolicyArns);
  const declaredNames = new Set(input.declaredPolicyNames);
  const added: AddedChild[] = [];
  for (const p of input.livePolicies) {
    if (declaredArns.has(p.arn)) continue;
    if (p.name !== undefined && declaredNames.has(p.name)) continue;
    added.push({
      resourceType: 'AWS::ApplicationAutoScaling::ScalingPolicy',
      identifier: `${p.arn}|${input.scalableDimension}`,
      label: p.name ?? p.arn,
      live: {
        PolicyName: p.name,
        ScalingTargetId: `${input.resourceId}|${input.scalableDimension}|${input.serviceNamespace}`,
      },
      siblingLookupId: p.arn,
    });
  }
  return added;
}

async function enumerateScalableTargetChildren(ctx: EnumeratorContext): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const ns = parent.declared.ServiceNamespace;
  const resourceId = parent.declared.ResourceId;
  const dimension = parent.declared.ScalableDimension;
  if (typeof ns !== 'string' || typeof resourceId !== 'string' || typeof dimension !== 'string') {
    return [];
  }

  const declaredPolicyArns: string[] = [];
  const declaredPolicyNames: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::ApplicationAutoScaling::ScalingPolicy') continue;
    const viaTargetId =
      r.declared.ScalingTargetId !== undefined &&
      parentRefMatches(r.declared.ScalingTargetId, parent.physicalId);
    const viaPair =
      r.declared.ResourceId === resourceId && r.declared.ScalableDimension === dimension;
    if (!viaTargetId && !viaPair) continue;
    if (r.physicalId) declaredPolicyArns.push(r.physicalId);
    if (typeof r.declared.PolicyName === 'string') declaredPolicyNames.push(r.declared.PolicyName);
  }

  const client = new ApplicationAutoScalingClient({ region, ...READ_RETRY });
  const livePolicies: AasScalingPolicy[] = [];
  let token: string | undefined;
  do {
    const r = await client.send(
      new DescribeScalingPoliciesCommand({
        ServiceNamespace: ns as AasServiceNamespace,
        ResourceId: resourceId,
        ScalableDimension: dimension as AasScalingPolicy['ScalableDimension'],
        NextToken: token,
      })
    );
    livePolicies.push(...(r.ScalingPolicies ?? []));
    token = r.NextToken;
  } while (token);

  return diffScalableTargetChildren({
    serviceNamespace: ns,
    resourceId,
    scalableDimension: dimension,
    declaredPolicyArns,
    declaredPolicyNames,
    livePolicies: livePolicies
      .filter((p): p is AasScalingPolicy & { PolicyARN: string } => typeof p.PolicyARN === 'string')
      .map((p) => ({ arn: p.PolicyARN, name: p.PolicyName })),
  });
}

export interface CodeDeployApplicationChildInput {
  applicationName: string;
  declaredGroupNames: string[];
  liveGroupNames: string[];
}

export function diffCodeDeployApplicationChildren(
  input: CodeDeployApplicationChildInput
): AddedChild[] {
  const app = input.applicationName;
  const declared = new Set(input.declaredGroupNames);
  const added: AddedChild[] = [];
  for (const name of input.liveGroupNames) {
    if (declared.has(name)) continue;
    added.push({
      resourceType: 'AWS::CodeDeploy::DeploymentGroup',
      identifier: `${app}|${name}`,
      label: name,
      live: { ApplicationName: app, DeploymentGroupName: name },
      siblingLookupId: name,
    });
  }
  return added;
}

async function enumerateCodeDeployApplicationChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const applicationName = parent.physicalId;
  if (!applicationName) return [];

  const declaredGroupNames: string[] = [];
  for (const r of desired.resources) {
    if (r.resourceType !== 'AWS::CodeDeploy::DeploymentGroup') continue;
    if (!parentRefMatches(r.declared.ApplicationName, applicationName)) continue;
    if (r.physicalId) declaredGroupNames.push(r.physicalId);
    if (typeof r.declared.DeploymentGroupName === 'string') {
      declaredGroupNames.push(r.declared.DeploymentGroupName);
    }
  }

  const client = new CodeDeployClient({ region, ...READ_RETRY });
  const liveGroupNames: string[] = [];
  let token: string | undefined;
  do {
    const r = await client.send(
      new ListDeploymentGroupsCommand({ applicationName, nextToken: token })
    );
    liveGroupNames.push(...(r.deploymentGroups ?? []));
    token = r.nextToken;
  } while (token);

  return diffCodeDeployApplicationChildren({ applicationName, declaredGroupNames, liveGroupNames });
}

// An ApplicationVersion's CC `Id` equals its version label.

export interface ElasticBeanstalkApplicationChildInput {
  applicationName: string;
  declaredVersionLabels: string[];
  declaredTemplateNames: string[];
  liveVersionLabels: string[];
  liveTemplateNames: string[];
}

export function diffElasticBeanstalkApplicationChildren(
  input: ElasticBeanstalkApplicationChildInput
): AddedChild[] {
  const app = input.applicationName;
  const added: AddedChild[] = [];
  const declaredVersions = new Set(input.declaredVersionLabels);
  for (const label of input.liveVersionLabels) {
    if (declaredVersions.has(label)) continue;
    added.push({
      resourceType: 'AWS::ElasticBeanstalk::ApplicationVersion',
      identifier: `${app}|${label}`,
      label,
      live: { ApplicationName: app, Id: label },
      siblingLookupId: label,
    });
  }
  const declaredTemplates = new Set(input.declaredTemplateNames);
  for (const name of input.liveTemplateNames) {
    if (declaredTemplates.has(name)) continue;
    added.push({
      resourceType: 'AWS::ElasticBeanstalk::ConfigurationTemplate',
      identifier: `${app}|${name}`,
      label: name,
      live: { ApplicationName: app, TemplateName: name },
      siblingLookupId: name,
    });
  }
  return added;
}

async function enumerateElasticBeanstalkApplicationChildren(
  ctx: EnumeratorContext
): Promise<AddedChild[]> {
  const { parent, desired, region } = ctx;
  const applicationName = parent.physicalId;
  if (!applicationName) return [];

  const declaredIdsOf = (type: string): string[] => {
    const out: string[] = [];
    for (const r of desired.resources) {
      if (r.resourceType !== type) continue;
      if (!parentRefMatches(r.declared.ApplicationName, applicationName)) continue;
      if (r.physicalId) out.push(r.physicalId);
    }
    return out;
  };

  const client = new ElasticBeanstalkClient({ region, ...READ_RETRY });
  const liveVersions: EbApplicationVersionDescription[] = [];
  let token: string | undefined;
  do {
    const r = await client.send(
      new DescribeApplicationVersionsCommand({ ApplicationName: applicationName, NextToken: token })
    );
    liveVersions.push(...(r.ApplicationVersions ?? []));
    token = r.NextToken;
  } while (token);
  const apps = await client.send(
    new DescribeApplicationsCommand({ ApplicationNames: [applicationName] })
  );
  const liveTemplateNames = apps.Applications?.[0]?.ConfigurationTemplates ?? [];

  return diffElasticBeanstalkApplicationChildren({
    applicationName,
    declaredVersionLabels: declaredIdsOf('AWS::ElasticBeanstalk::ApplicationVersion'),
    declaredTemplateNames: declaredIdsOf('AWS::ElasticBeanstalk::ConfigurationTemplate'),
    liveVersionLabels: liveVersions
      .map((v) => v.VersionLabel)
      .filter((l): l is string => typeof l === 'string'),
    liveTemplateNames,
  });
}
