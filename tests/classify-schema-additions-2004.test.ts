// #2004 — AWS added two properties to registry schemas that Cloud Control now returns at their
// AWS default on every existing resource, so a clean deploy (and every baseline) surfaced them:
//   AWS::IAM::Role.MaxSigninSessionDuration = 3600 (the 1-hour minimum, unset roles read it)
//   AWS::RDS::DBCluster.EnableVPCNetworking = true (every cluster in a VPC)
// Both are tier-1 KNOWN_DEFAULTS pins: the default folds, any change away from it surfaces.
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
    emptySchema(['MasterUserPassword'])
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
