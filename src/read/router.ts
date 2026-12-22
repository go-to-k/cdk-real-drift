import { type CloudControlClient, GetResourceCommand } from '@aws-sdk/client-cloudcontrol';
import { isResourceNotFoundError } from '../aws-errors.js';
import { partitionForRegion } from '../desired/template-adapter.js';
import { OVERRIDE_READABLE_WRITEONLY } from '../schema/schema-strip.js';
import type { DesiredResource } from '../types.js';
import {
  isOverrideReadResult,
  resolveEc2EipCcIdentifier,
  SDK_OVERRIDES,
  SDK_SUPPLEMENTS,
} from './overrides.js';

export interface ReadResult {
  live?: Record<string, unknown>;
  skippedReason?: string;
  deleted?: boolean;
  // Exempted props a supplement failed to read; classify reports each as readGap, not declared
  // drift.
  readGapPaths?: string[];
}

// CC identifier adapters: undefined falls back to the physical id. May be async, so await before
// applying `??`.
export const CC_IDENTIFIER_ADAPTERS: Record<
  string,
  (
    physicalId: string,
    declared: Record<string, unknown>,
    region?: string,
    account?: string
  ) => string | undefined | Promise<string | undefined>
> = {
  'AWS::AppSync::GraphQLApi': (pid) => (pid.startsWith('arn:') ? pid.split('/').pop() : pid),
  // CC wants the bare JobDefinitionName: no ARN wrapper, no `:<revision>`.
  'AWS::Batch::JobDefinition': (pid) => {
    const tail = pid.startsWith('arn:') ? (pid.split('/').pop() ?? pid) : pid;
    return tail.replace(/:\d+$/, '');
  },
  // The service strips a trailing `/` from Prefix but CFn keeps it as physical id; unstripped
  // reads NotFound.
  'AWS::ECR::RepositoryCreationTemplate': (pid) => pid.replace(/\/$/, ''),
  // Composite CC ids are `|`-separated, in primaryIdentifier order (parent-first or child-first
  // varies by type).
  'AWS::Cognito::UserPoolClient': compositeWith('UserPoolId'),
  'AWS::Cognito::UserPoolGroup': compositeWith('UserPoolId'),
  'AWS::Cognito::UserPoolIdentityProvider': compositeWith('UserPoolId'),
  'AWS::Cognito::UserPoolUser': compositeWith('UserPoolId'),
  'AWS::ApiGatewayV2::Stage': compositeWith('ApiId'),
  'AWS::ApiGatewayV2::Route': compositeWith('ApiId'),
  'AWS::ApiGatewayV2::Integration': compositeWith('ApiId'),
  'AWS::ApiGatewayV2::Model': compositeWith('ApiId'),
  'AWS::ApiGatewayV2::Deployment': compositeWith('ApiId'),
  'AWS::ApiGatewayV2::ApiMapping': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const domainName = declared.DomainName;
    return typeof domainName === 'string' && domainName.length > 0
      ? `${pid}|${domainName}`
      : undefined;
  },
  'AWS::ApiGatewayV2::Authorizer': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const apiId = declared.ApiId;
    return typeof apiId === 'string' && apiId.length > 0 ? `${pid}|${apiId}` : undefined;
  },
  'AWS::AppConfig::Environment': compositeWith('ApplicationId'),
  'AWS::AppConfig::ConfigurationProfile': compositeWith('ApplicationId'),
  'AWS::AppConfig::HostedConfigurationVersion': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const appId = declared.ApplicationId;
    const profileId = declared.ConfigurationProfileId;
    return typeof appId === 'string' &&
      appId.length > 0 &&
      typeof profileId === 'string' &&
      profileId.length > 0
      ? `${appId}|${profileId}|${pid}`
      : undefined;
  },
  'AWS::AppConfig::Deployment': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const appId = declared.ApplicationId;
    const envId = declared.EnvironmentId;
    return typeof appId === 'string' &&
      appId.length > 0 &&
      typeof envId === 'string' &&
      envId.length > 0
      ? `${appId}|${envId}|${pid}`
      : undefined;
  },
  'AWS::ApiGateway::Model': compositeWith('RestApiId'),
  'AWS::ApiGateway::RequestValidator': compositeWith('RestApiId'),
  'AWS::ApiGateway::Resource': compositeWith('RestApiId'),
  'AWS::ApiGateway::Stage': compositeWith('RestApiId'),
  'AWS::ApiGateway::Authorizer': compositeWith('RestApiId'),
  'AWS::Cognito::UserPoolDomain': compositeWith('UserPoolId'),
  'AWS::Cognito::UserPoolResourceServer': compositeWith('UserPoolId'),
  'AWS::AutoScaling::LifecycleHook': compositeWith('AutoScalingGroupName'),
  'AWS::CodeDeploy::DeploymentGroup': compositeWith('ApplicationName'),
  'AWS::ElasticBeanstalk::ConfigurationTemplate': compositeWith('ApplicationName'),
  'AWS::ElasticBeanstalk::ApplicationVersion': compositeWith('ApplicationName'),
  'AWS::AutoScaling::ScheduledAction': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const asg = declared.AutoScalingGroupName;
    return typeof asg === 'string' && asg.length > 0 ? `${pid}|${asg}` : undefined;
  },
  'AWS::ApiGateway::Deployment': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const restApiId = declared.RestApiId;
    return typeof restApiId === 'string' && restApiId.length > 0
      ? `${pid}|${restApiId}`
      : undefined;
  },
  'AWS::ApiGateway::DocumentationPart': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const restApiId = declared.RestApiId;
    return typeof restApiId === 'string' && restApiId.length > 0
      ? `${pid}|${restApiId}`
      : undefined;
  },
  // Empty BasePath form `<DomainName>|` is best-effort, not live-confirmed.
  'AWS::ApiGateway::BasePathMapping': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const domainName = declared.DomainName;
    if (typeof domainName !== 'string' || domainName.length === 0) return undefined;
    const basePath = typeof declared.BasePath === 'string' ? declared.BasePath : '';
    return `${domainName}|${basePath}`;
  },
  'AWS::ApplicationAutoScaling::ScalingPolicy': scalingPolicyComposite,
  'AWS::ECS::Service': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const cluster = declared.Cluster;
    return typeof cluster === 'string' && cluster.length > 0 ? `${pid}|${cluster}` : undefined;
  },
  'AWS::Logs::SubscriptionFilter': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const lg = declared.LogGroupName;
    return typeof lg === 'string' && lg.length > 0 ? `${pid}|${lg}` : undefined;
  },
  'AWS::Logs::LogStream': compositeWith('LogGroupName'),
  'AWS::SSM::MaintenanceWindowTarget': compositeWith('WindowId'),
  'AWS::SSM::MaintenanceWindowTask': compositeWith('WindowId'),
  'AWS::EC2::TransitGatewayRouteTablePropagation': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const rtb = declared.TransitGatewayRouteTableId;
    const att = declared.TransitGatewayAttachmentId;
    return typeof rtb === 'string' && rtb.length > 0 && typeof att === 'string' && att.length > 0
      ? `${rtb}|${att}`
      : undefined;
  },
  'AWS::EC2::VPCCidrBlock': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const vpcId = declared.VpcId;
    return typeof vpcId === 'string' && vpcId.length > 0 ? `${pid}|${vpcId}` : undefined;
  },
  'AWS::ApiGatewayV2::RouteResponse': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const apiId = declared.ApiId;
    const routeId = declared.RouteId;
    return typeof apiId === 'string' &&
      apiId.length > 0 &&
      typeof routeId === 'string' &&
      routeId.length > 0
      ? `${apiId}|${routeId}|${pid}`
      : undefined;
  },
  'AWS::ApiGatewayV2::IntegrationResponse': (pid, declared) => {
    if (pid.includes('|')) return pid;
    const apiId = declared.ApiId;
    const integrationId = declared.IntegrationId;
    return typeof apiId === 'string' &&
      apiId.length > 0 &&
      typeof integrationId === 'string' &&
      integrationId.length > 0
      ? `${apiId}|${integrationId}|${pid}`
      : undefined;
  },
  'AWS::GuardDuty::Filter': compositeWith('DetectorId'),
  'AWS::GuardDuty::IPSet': compositeChildFirstWith('DetectorId'),
  'AWS::GuardDuty::ThreatIntelSet': compositeChildFirstWith('DetectorId'),
  'AWS::GuardDuty::ThreatEntitySet': compositeChildFirstWith('DetectorId'),
  'AWS::GuardDuty::TrustedEntitySet': compositeChildFirstWith('DetectorId'),
  'AWS::GuardDuty::PublishingDestination': compositeWith('DetectorId'),
  // Custom-bus id is `bus|rule` but CC needs the rule ARN; a bare name resolves only on the
  // default bus.
  'AWS::Events::Rule': (pid, declared, region, account) => {
    const bar = pid.lastIndexOf('|');
    if (bar < 0) return pid;
    const busName = pid.slice(0, bar);
    const ruleName = pid.slice(bar + 1);
    const busArn = declared.EventBusName;
    if (typeof busArn === 'string' && busArn.includes(':event-bus/'))
      return `${busArn.replace(':event-bus/', ':rule/')}/${ruleName}`;
    if (region && account) {
      const { partition } = partitionForRegion(region);
      return `arn:${partition}:events:${region}:${account}:rule/${busName}/${ruleName}`;
    }
    return undefined;
  },
  // Reads use the SDK override, so this adapter serves only the revert path (CC UpdateResource).
  'AWS::EC2::EIP': (physicalId, _declared, region) =>
    resolveEc2EipCcIdentifier(physicalId, region ?? ''),
};

// Flat-form ScalingPolicy has no ScalingTargetId; take declared.ScalableDimension instead.
function scalingPolicyComposite(
  pid: string,
  declared: Record<string, unknown>
): string | undefined {
  if (pid.includes('|')) return pid;
  const targetId = declared.ScalingTargetId;
  const dimension =
    typeof targetId === 'string'
      ? targetId.split('|')[1]
      : typeof declared.ScalableDimension === 'string'
        ? declared.ScalableDimension
        : undefined;
  return dimension ? `${pid}|${dimension}` : undefined;
}

function compositeWith(
  parentKey: string
): (pid: string, declared: Record<string, unknown>) => string | undefined {
  return (pid, declared) => {
    if (pid.includes('|')) return pid;
    const parent = declared[parentKey];
    return typeof parent === 'string' && parent.length > 0 ? `${parent}|${pid}` : undefined;
  };
}

function compositeChildFirstWith(
  parentKey: string
): (pid: string, declared: Record<string, unknown>) => string | undefined {
  return (pid, declared) => {
    if (pid.includes('|')) return pid;
    const parent = declared[parentKey];
    return typeof parent === 'string' && parent.length > 0 ? `${pid}|${parent}` : undefined;
  };
}

function collectSupplementReadGaps(
  resourceType: string,
  live: Record<string, unknown>,
  error: unknown
): string[] {
  const exempt = OVERRIDE_READABLE_WRITEONLY[resourceType];
  const gaps: string[] = [];
  for (const path of exempt ?? []) {
    if (!(path in live)) gaps.push(path);
  }
  const call = (error as Error)?.name || 'unknown error';
  const gap = gaps.length
    ? ` — treating ${gaps.join(', ')} as an unverifiable read-gap (grant the missing read permission to detect out-of-band drift on it)`
    : '';
  process.stderr.write(
    `[cdkrd] warning: supplement read for ${resourceType} failed (${call})${gap}\n`
  );
  return gaps;
}

export async function readLive(
  cc: CloudControlClient,
  resource: DesiredResource,
  region: string,
  accountId: string
): Promise<ReadResult> {
  const { resourceType, physicalId, declared } = resource;
  if (resourceType.startsWith('Custom::') || resourceType === 'AWS::CloudFormation::CustomResource')
    return { skippedReason: 'custom resource — no cloud-side model to read' };
  const override = SDK_OVERRIDES[resourceType];
  if (override) {
    try {
      const result = await override({ physicalId: physicalId ?? '', declared, region, accountId });
      if (result === undefined)
        return { skippedReason: 'SDK override: target not resolvable from template' };
      if (isOverrideReadResult(result))
        return { live: result.model, readGapPaths: result.readGapPaths };
      return { live: result };
    } catch (e) {
      if (isResourceNotFoundError(e)) return { deleted: true };
      return { skippedReason: `SDK override (${resourceType}): ${(e as Error).name}` };
    }
  }
  try {
    const adapted = await CC_IDENTIFIER_ADAPTERS[resourceType]?.(
      physicalId ?? '',
      declared,
      region,
      accountId
    );
    const identifier = adapted ?? physicalId ?? '';
    const g = await cc.send(
      new GetResourceCommand({ TypeName: resourceType, Identifier: identifier })
    );
    const live = JSON.parse(g.ResourceDescription?.Properties ?? '{}') as Record<string, unknown>;
    const supplement = SDK_SUPPLEMENTS[resourceType];
    if (supplement) {
      try {
        const extra = await supplement({
          physicalId: physicalId ?? '',
          declared,
          region,
          accountId,
        });
        // A read-gap result drops those props from the CC model: CC echoes empty Lambda
        // Environment.Variables when KMS decrypt fails.
        if (isOverrideReadResult(extra)) {
          Object.assign(live, extra.model);
          for (const p of extra.readGapPaths) delete live[p];
          return { live, readGapPaths: extra.readGapPaths };
        }
        if (extra) Object.assign(live, extra);
      } catch (e) {
        const readGapPaths = collectSupplementReadGaps(resourceType, live, e);
        return { live, readGapPaths };
      }
    }
    return { live };
  } catch (e) {
    if (isResourceNotFoundError(e)) return { deleted: true };
    return { skippedReason: `CC API: ${(e as Error).name}` };
  }
}
