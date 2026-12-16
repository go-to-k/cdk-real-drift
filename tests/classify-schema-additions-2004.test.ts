// #2004 — AWS added two properties to registry schemas that Cloud Control now returns at their
// AWS default on every existing resource, so a clean deploy (and every baseline) surfaced them:
//   AWS::IAM::Role.MaxSigninSessionDuration — follows the live MaxSessionDuration while unset
//   AWS::RDS::DBCluster.EnableVPCNetworking — true, except an express-configuration cluster
// Both are derived (tier-2) defaults: the default folds, any change away from it surfaces.
import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { Finding, SchemaInfo } from '../src/types.js';

const tier = (fs: Finding[], t: string) =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();

const emptySchema = (writeOnly: string[] = []): SchemaInfo => ({
  readOnly: new Set(['Arn', 'RoleId', 'Endpoint']),
  writeOnly: new Set(writeOnly),
  createOnly: new Set(),
  readOnlyPaths: ['Arn', 'RoleId', 'Endpoint'],
  writeOnlyPaths: writeOnly,
  createOnlyPaths: [],
  defaults: {},
  defaultPaths: {},
});

const assumeRole = {
  Version: '2012-10-17',
  Statement: [
    { Effect: 'Allow', Principal: { Service: 'lambda.amazonaws.com' }, Action: 'sts:AssumeRole' },
  ],
};

const role = (live: Record<string, unknown>) =>
  classifyResource(
    {
      logicalId: 'Role',
      resourceType: 'AWS::IAM::Role',
      physicalId: 'CdkrdLive2004-Role',
      declared: { AssumeRolePolicyDocument: assumeRole },
    },
    {
      RoleName: 'CdkrdLive2004-Role',
      AssumeRolePolicyDocument: assumeRole,
      MaxSessionDuration: 3600,
      Path: '/',
      ...live,
    },
    emptySchema()
  );

describe('#2004 AWS::IAM::Role MaxSigninSessionDuration', () => {
  it('an unset value follows MaxSessionDuration (10800 role folds)', () => {
    const findings = role({ MaxSessionDuration: 10800, MaxSigninSessionDuration: 10800 });
    expect(tier(findings, 'undeclared')).toEqual(['MaxSessionDuration']);
    expect(tier(findings, 'atDefault')).toContain('MaxSigninSessionDuration');
  });

  it('a sign-in duration diverging from MaxSessionDuration surfaces, even at 3600', () => {
    const findings = role({ MaxSessionDuration: 10800, MaxSigninSessionDuration: 3600 });
    expect(tier(findings, 'undeclared')).toContain('MaxSigninSessionDuration');
  });

  it('an undeclared 3600 folds atDefault (clean deploy and old baselines stay clean)', () => {
    const findings = role({ MaxSigninSessionDuration: 3600 });
    expect(tier(findings, 'undeclared')).toEqual([]);
    expect(tier(findings, 'atDefault')).toContain('MaxSigninSessionDuration');
  });

  it('an out-of-band longer sign-in session surfaces', () => {
    expect(tier(role({ MaxSigninSessionDuration: 7200 }), 'undeclared')).toEqual([
      'MaxSigninSessionDuration',
    ]);
  });
});

const clusterDeclared = {
  Engine: 'aurora-postgresql',
  MasterUsername: 'cdkrd',
  MasterUserPassword: 'x',
  DBSubnetGroupName: 'cdkrdlive2004-subnetgroup',
  StorageEncrypted: true,
};

const cluster = (live: Record<string, unknown>, declared: Record<string, unknown> = {}) =>
  classifyResource(
    {
      logicalId: 'Cluster',
      resourceType: 'AWS::RDS::DBCluster',
      physicalId: 'cdkrdlive2004-cluster',
      declared: { ...clusterDeclared, ...declared },
    },
    {
      Engine: 'aurora-postgresql',
      MasterUsername: 'cdkrd',
      DBSubnetGroupName: 'cdkrdlive2004-subnetgroup',
      StorageEncrypted: true,
      ...live,
    },
    // The real registry schema marks the restore sources and the express switch writeOnly.
    emptySchema([
      'MasterUserPassword',
      'SnapshotIdentifier',
      'SourceDBClusterIdentifier',
      'WithExpressConfiguration',
    ])
  );

describe('#2004 AWS::RDS::DBCluster EnableVPCNetworking', () => {
  it('an undeclared true folds atDefault', () => {
    const findings = cluster({ EnableVPCNetworking: true });
    expect(tier(findings, 'undeclared')).toEqual([]);
    expect(tier(findings, 'atDefault')).toContain('EnableVPCNetworking');
  });

  it('an out-of-band VPC networking disable (undeclared false) surfaces', () => {
    const findings = cluster({
      EnableVPCNetworking: false,
      EnableInternetAccessGateway: true,
      EnableIAMDatabaseAuthentication: true,
    });
    expect(tier(findings, 'undeclared')).toEqual([
      'EnableIAMDatabaseAuthentication',
      'EnableInternetAccessGateway',
      'EnableVPCNetworking',
    ]);
  });

  it('a snapshot-restored cluster reading false is not flagged (may be inherited)', () => {
    const findings = cluster(
      { EnableVPCNetworking: false },
      { SnapshotIdentifier: 'arn:aws:rds:ap-northeast-1:123456789012:cluster-snapshot:s' }
    );
    expect(tier(findings, 'undeclared')).not.toContain('EnableVPCNetworking');
  });
});

describe('#2004 express-configuration Aurora cluster', () => {
  // A barest `WithExpressConfiguration: true` cluster, live read (ap-northeast-1).
  const expressLive = {
    Engine: 'aurora-postgresql',
    EnableVPCNetworking: false,
    EnableInternetAccessGateway: true,
    EnableIAMDatabaseAuthentication: true,
    MasterUsername: 'postgres',
    ServerlessV2ScalingConfiguration: {
      SecondsUntilAutoPause: 300,
      MinCapacity: 0,
      MaxCapacity: 16,
    },
  };
  const express = (live: Record<string, unknown>) =>
    classifyResource(
      {
        logicalId: 'Cluster',
        resourceType: 'AWS::RDS::DBCluster',
        physicalId: 'cdkrdlive2004d-cluster',
        declared: { Engine: 'aurora-postgresql', WithExpressConfiguration: true },
      },
      live,
      emptySchema(['WithExpressConfiguration'])
    );

  it('a clean express deploy has zero undeclared findings', () => {
    expect(tier(express(expressLive), 'undeclared')).toEqual([]);
  });

  it('an out-of-band move into a VPC on an express cluster surfaces', () => {
    const findings = express({
      ...expressLive,
      EnableVPCNetworking: true,
      EnableInternetAccessGateway: false,
    });
    expect(tier(findings, 'undeclared')).toEqual([
      'EnableInternetAccessGateway',
      'EnableVPCNetworking',
    ]);
  });

  it('an out-of-band disable of the gateway or IAM auth on an express cluster surfaces', () => {
    const findings = express({
      ...expressLive,
      EnableInternetAccessGateway: false,
      EnableIAMDatabaseAuthentication: false,
    });
    expect(tier(findings, 'undeclared')).toEqual([
      'EnableIAMDatabaseAuthentication',
      'EnableInternetAccessGateway',
    ]);
  });

  it('a non-express cluster reading the gateway and IAM auth off stays clean', () => {
    const findings = cluster({
      EnableVPCNetworking: true,
      EnableInternetAccessGateway: false,
      EnableIAMDatabaseAuthentication: false,
    });
    expect(tier(findings, 'undeclared')).toEqual([]);
  });
});

describe('#2004 review: restore gate and string booleans', () => {
  it('a DECLARED AutoMinorVersionUpgrade=false on a restored cluster still surfaces when live is true', () => {
    const findings = classifyResource(
      {
        logicalId: 'Cluster',
        resourceType: 'AWS::RDS::DBCluster',
        physicalId: 'restored',
        declared: { Engine: 'mysql', SnapshotIdentifier: 'snap', AutoMinorVersionUpgrade: false },
      },
      { Engine: 'mysql', AutoMinorVersionUpgrade: true },
      emptySchema(['SnapshotIdentifier'])
    );
    expect(tier(findings, 'declared')).toEqual(['AutoMinorVersionUpgrade']);
  });

  it('WithExpressConfiguration resolved to the string "true" is treated as express', () => {
    const findings = classifyResource(
      {
        logicalId: 'Cluster',
        resourceType: 'AWS::RDS::DBCluster',
        physicalId: 'express',
        declared: { Engine: 'aurora-postgresql', WithExpressConfiguration: 'true' },
      },
      {
        Engine: 'aurora-postgresql',
        EnableVPCNetworking: false,
        EnableInternetAccessGateway: true,
        EnableIAMDatabaseAuthentication: true,
        MasterUsername: 'postgres',
        ServerlessV2ScalingConfiguration: {
          SecondsUntilAutoPause: 300,
          MinCapacity: 0,
          MaxCapacity: 16,
        },
      },
      emptySchema(['WithExpressConfiguration'])
    );
    expect(tier(findings, 'undeclared')).toEqual([]);
  });
});

describe('#2004 review: declared off-state on an express cluster', () => {
  it('a declared EnableInternetAccessGateway=false turned on out of band surfaces', () => {
    const findings = classifyResource(
      {
        logicalId: 'Cluster',
        resourceType: 'AWS::RDS::DBCluster',
        physicalId: 'express',
        declared: {
          Engine: 'aurora-postgresql',
          WithExpressConfiguration: 'true',
          EnableVPCNetworking: true,
          EnableInternetAccessGateway: false,
        },
      },
      {
        Engine: 'aurora-postgresql',
        EnableVPCNetworking: true,
        EnableInternetAccessGateway: true,
        EnableIAMDatabaseAuthentication: true,
        MasterUsername: 'postgres',
        ServerlessV2ScalingConfiguration: {
          SecondsUntilAutoPause: 300,
          MinCapacity: 0,
          MaxCapacity: 16,
        },
      },
      emptySchema(['WithExpressConfiguration'])
    );
    expect(tier(findings, 'declared')).toEqual(['EnableInternetAccessGateway']);
  });
});
