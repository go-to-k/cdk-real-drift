// classify and revert/plan must both derive here; also wire each new path into
// derivedRevertDefaultFor.

export function route53HealthCheckDerivedPort(hcType: unknown): number | undefined {
  return hcType === 'HTTP' || hcType === 'HTTP_STR_MATCH'
    ? 80
    : hcType === 'HTTPS' || hcType === 'HTTPS_STR_MATCH'
      ? 443
      : undefined;
}

export function elbTargetGroupDerivedHealthCheckProtocol(
  protocol: unknown,
  targetType: unknown
): string | undefined {
  if (protocol === 'GENEVE') return 'TCP';
  if (protocol === 'HTTPS') return 'HTTPS';
  if (
    (protocol === 'TCP' || protocol === 'TLS' || protocol === 'UDP' || protocol === 'TCP_UDP') &&
    targetType !== 'alb'
  ) {
    return 'TCP';
  }
  return undefined;
}

export function elbTargetGroupDerivedHealthCheckPort(protocol: unknown): string | undefined {
  return protocol === 'GENEVE' ? '80' : undefined;
}

export function logsDeliveryDerivedRetention(logGroupClass: unknown): number | undefined {
  return logGroupClass === 'DELIVERY' ? 2 : undefined;
}

// SourceDBInstanceIdentifier is write-only: pass it from the pre-strip or desired model.
export function rdsReplicaDerivedBackupRetention(
  sourceDbInstanceIdentifier: unknown
): number | undefined {
  return sourceDbInstanceIdentifier !== undefined ? 0 : undefined;
}

// WithExpressConfiguration (write-only, pass the desired value) creates the cluster outside a VPC
// with IAM auth on.
export const RDS_CLUSTER_NETWORKING_PATHS = [
  'EnableVPCNetworking',
  'EnableInternetAccessGateway',
  'EnableIAMDatabaseAuthentication',
] as const;
export type RdsClusterNetworkingPath = (typeof RDS_CLUSTER_NETWORKING_PATHS)[number];
export function isRdsExpressCluster(withExpressConfiguration: unknown): boolean {
  return withExpressConfiguration === true || withExpressConfiguration === 'true';
}
export function rdsClusterDerivedNetworkingDefaults(
  withExpressConfiguration: unknown
): Record<RdsClusterNetworkingPath, boolean> {
  const express = isRdsExpressCluster(withExpressConfiguration);
  return {
    EnableVPCNetworking: !express,
    EnableInternetAccessGateway: express,
    EnableIAMDatabaseAuthentication: express,
  };
}

export function ecsDaemonDerivedMaximumPercent(schedulingStrategy: unknown): number | undefined {
  return schedulingStrategy === 'DAEMON' ? 100 : undefined;
}
export function ecsDaemonDerivedMinimumHealthyPercent(
  schedulingStrategy: unknown
): number | undefined {
  return schedulingStrategy === 'DAEMON' ? 0 : undefined;
}

// A bare `remove` fails: CC's model echoes DesiredCount, which ECS rejects for DAEMON. Write this
// object; REVERT_COMPANION_REMOVES drops the echo.
export function ecsDaemonDerivedDeploymentConfiguration(
  schedulingStrategy: unknown
): Record<string, unknown> | undefined {
  if (schedulingStrategy !== 'DAEMON') return undefined;
  return {
    BakeTimeInMinutes: 0,
    Strategy: 'ROLLING',
    DeploymentCircuitBreaker: {
      ThresholdConfiguration: { Type: 'BOUNDED_PERCENT', Value: 50 },
      Enable: false,
      ResetOnHealthyTask: true,
      Rollback: false,
    },
    MaximumPercent: 100,
    MinimumHealthyPercent: 0,
  };
}
