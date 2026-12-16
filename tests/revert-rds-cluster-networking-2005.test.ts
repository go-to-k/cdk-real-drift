import {
  type DBCluster,
  DescribeDBClustersCommand,
  ModifyDBClusterCommand,
  RDSClient,
} from '@aws-sdk/client-rds';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { UNRESOLVED } from '../src/normalize/intrinsic-resolver.js';
import type { OverrideCtx } from '../src/read/overrides.js';
import { buildRevertPlan, type PatchOp } from '../src/revert/plan.js';
import { resolveSdkWriter, SDK_GROUP_WRITERS } from '../src/revert/writers.js';
import type { Finding } from '../src/types.js';

// #2005: an out-of-band move of an Aurora PostgreSQL cluster between VPC networking and
// internet-access-gateway mode cannot be reverted as three Cloud Control removes — RDS
// validates the networking mode as ONE ModifyDBCluster, which also needs the subnet group
// and the master-user auth type (and a password when going back into a VPC).

const rds = mockClient(RDSClient);
const T = 'AWS::RDS::DBCluster';
const ID = 'stack-cluster-abc';
const writer = SDK_GROUP_WRITERS[T]!.writer;

const VPC_DECLARED = {
  Engine: 'aurora-postgresql',
  DBSubnetGroupName: 'stack-subnets-xyz',
  MasterUsername: 'cdkrd',
  MasterUserPassword: 'Literal-Pass-123',
  VpcSecurityGroupIds: ['sg-0123'],
};
const EXPRESS_DECLARED = { Engine: 'aurora-postgresql', WithExpressConfiguration: true };

const ctx = (declared: Record<string, unknown>): OverrideCtx => ({
  physicalId: ID,
  declared,
  region: 'ap-northeast-1',
  accountId: '123456789012',
  resourceType: T,
});
const removeOp = (path: string, prior: unknown): PatchOp => ({
  op: 'remove',
  path: `/${path}`,
  prior,
  human: '',
});
const addOp = (path: string, value: unknown, prior: unknown): PatchOp => ({
  op: 'add',
  path: `/${path}`,
  value,
  prior,
  human: '',
});
const describes = (c: Partial<DBCluster>): void => {
  rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [{ DBClusterIdentifier: ID, ...c }] });
};
const GATEWAY_LIVE = {
  VPCNetworkingEnabled: false,
  InternetAccessGatewayEnabled: true,
  IAMDatabaseAuthenticationEnabled: true,
};
const VPC_LIVE = {
  VPCNetworkingEnabled: true,
  InternetAccessGatewayEnabled: false,
  IAMDatabaseAuthenticationEnabled: false,
};
const disableOps = (): PatchOp[] => [
  removeOp('EnableInternetAccessGateway', true),
  removeOp('EnableVPCNetworking', false),
  removeOp('EnableIAMDatabaseAuthentication', true),
];

beforeEach(() => rds.reset());

describe('RDS DBCluster networking writer (#2005)', () => {
  it('VPC cluster disabled out of band: ONE ModifyDBCluster back into the VPC with subnet group, password and SGs', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(ctx(VPC_DECLARED), disableOps());
    const calls = rds.commandCalls(ModifyDBClusterCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.args[0].input).toEqual({
      DBClusterIdentifier: ID,
      ApplyImmediately: true,
      EnableVPCNetworking: true,
      DBSubnetGroupName: 'stack-subnets-xyz',
      EnableInternetAccessGateway: false,
      EnableIAMDatabaseAuthentication: false,
      MasterUserAuthenticationType: 'password',
      MasterUserPassword: 'Literal-Pass-123',
      VpcSecurityGroupIds: ['sg-0123'],
    });
  });

  it('IAM auth recorded ON (no IAM op): the restore leaves IAM auth unchanged', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(ctx(VPC_DECLARED), [
      removeOp('EnableInternetAccessGateway', true),
      removeOp('EnableVPCNetworking', false),
    ]);
    const input = rds.commandCalls(ModifyDBClusterCommand)[0]!.args[0].input;
    expect(input.EnableIAMDatabaseAuthentication).toBeUndefined();
    expect(input.EnableVPCNetworking).toBe(true);
  });

  it('express cluster moved INTO a VPC out of band: back to gateway mode with iam-db-auth, no password', async () => {
    describes(VPC_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    // plan.ts derives the express defaults, so the ops are explicit adds.
    await writer(ctx(EXPRESS_DECLARED), [
      addOp('EnableVPCNetworking', false, true),
      addOp('EnableInternetAccessGateway', true, false),
      addOp('EnableIAMDatabaseAuthentication', true, false),
    ]);
    expect(rds.commandCalls(ModifyDBClusterCommand)[0]!.args[0].input).toEqual({
      DBClusterIdentifier: ID,
      ApplyImmediately: true,
      EnableVPCNetworking: false,
      EnableInternetAccessGateway: true,
      EnableIAMDatabaseAuthentication: true,
      MasterUserAuthenticationType: 'iam-db-auth',
    });
  });

  it('express cluster with bare removes still derives gateway mode from WithExpressConfiguration', async () => {
    describes(VPC_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(ctx(EXPRESS_DECLARED), [removeOp('EnableVPCNetworking', true)]);
    const input = rds.commandCalls(ModifyDBClusterCommand)[0]!.args[0].input;
    expect(input.EnableVPCNetworking).toBe(false);
    expect(input.MasterUserAuthenticationType).toBe('iam-db-auth');
    expect(input.MasterUserPassword).toBeUndefined();
  });

  it.each([
    [
      'ManageMasterUserPassword',
      { ...VPC_DECLARED, MasterUserPassword: undefined, ManageMasterUserPassword: true },
      /Secrets Manager/,
    ],
    [
      'a dynamic-reference password',
      { ...VPC_DECLARED, MasterUserPassword: UNRESOLVED },
      /no literal MasterUserPassword/,
    ],
    [
      'no password',
      { ...VPC_DECLARED, MasterUserPassword: undefined },
      /no literal MasterUserPassword/,
    ],
    [
      'no subnet group',
      { ...VPC_DECLARED, DBSubnetGroupName: undefined },
      /no resolvable DBSubnetGroupName/,
    ],
  ])('refuses (no write) with the manual command when %s', async (_n, declared, why) => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    const err = await writer(ctx(declared), disableOps()).then(
      () => undefined,
      (e: Error) => e.message
    );
    expect(err).toMatch(why);
    expect(err).toContain(
      `aws rds modify-db-cluster --region ap-northeast-1 --db-cluster-identifier ${ID} --enable-vpc-networking`
    );
    expect(err).toContain('--master-user-password <password>');
    expect(err).not.toContain('Literal-Pass-123');
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('aborts without writing when the live flags changed since check', async () => {
    describes(VPC_LIVE); // someone already restored it
    rds.on(ModifyDBClusterCommand).resolves({});
    await expect(writer(ctx(VPC_DECLARED), disableOps())).rejects.toThrow(/changed since check/);
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('aborts without writing when the live VPC mode is unknown', async () => {
    describes({ ...GATEWAY_LIVE, VPCNetworkingEnabled: undefined });
    rds.on(ModifyDBClusterCommand).resolves({});
    await expect(
      writer(ctx(VPC_DECLARED), [removeOp('EnableVPCNetworking', undefined)])
    ).rejects.toThrow(/re-run check/);
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('refuses an IAM/gateway-only op set (EnableVPCNetworking deselected) without any AWS call', async () => {
    await expect(
      writer(ctx(VPC_DECLARED), [removeOp('EnableIAMDatabaseAuthentication', true)])
    ).rejects.toThrow(/together with EnableVPCNetworking/);
    expect(rds.commandCalls(DescribeDBClustersCommand)).toHaveLength(0);
  });

  it('refuses an op outside the three networking flags before any AWS call', async () => {
    await expect(
      writer(ctx(VPC_DECLARED), [...disableOps(), removeOp('Port', 5432)])
    ).rejects.toThrow(/Port/);
    expect(rds.calls()).toHaveLength(0);
  });

  it('a declared VpcSecurityGroupIds op (read back empty outside a VPC) rides the same call', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(ctx(VPC_DECLARED), [
      addOp('VpcSecurityGroupIds', ['sg-0123'], []),
      ...disableOps(),
    ]);
    const calls = rds.commandCalls(ModifyDBClusterCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.args[0].input.VpcSecurityGroupIds).toEqual(['sg-0123']);
    expect(calls[0]!.args[0].input.EnableVPCNetworking).toBe(true);
  });

  it('refuses a VpcSecurityGroupIds target that is not the resolved declared list', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await expect(
      writer(ctx(VPC_DECLARED), [addOp('VpcSecurityGroupIds', ['sg-other'], []), ...disableOps()])
    ).rejects.toThrow(/VpcSecurityGroupIds/);
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('refuses a VpcSecurityGroupIds op when the target is gateway mode', async () => {
    describes(VPC_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await expect(
      writer(ctx(EXPRESS_DECLARED), [
        addOp('VpcSecurityGroupIds', ['sg-0123'], []),
        addOp('EnableVPCNetworking', false, true),
      ])
    ).rejects.toThrow(/cannot carry VpcSecurityGroupIds/);
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('resolveSdkWriter routes a networking-only op set to the group writer', () => {
    expect(resolveSdkWriter(T, disableOps())).toBe(writer);
    expect(resolveSdkWriter(T, [removeOp('Port', 1)])).toBeUndefined();
  });
});

const F = (path: string, actual: unknown, over: Partial<Finding> = {}): Finding => ({
  tier: 'undeclared',
  logicalId: 'Cluster',
  physicalId: ID,
  resourceType: T,
  path,
  actual,
  ...over,
});
const declaredFor = (d: Record<string, unknown>) => () => d;
const OPTS = {
  removeUnrecorded: true,
  identity: { accountId: '123456789012', region: 'ap-northeast-1' },
};

describe('buildRevertPlan — RDS DBCluster networking group (#2005)', () => {
  const disabled = [
    F('EnableInternetAccessGateway', true),
    F('EnableVPCNetworking', false),
    F('EnableIAMDatabaseAuthentication', true),
  ];

  it('batches the three networking findings into ONE sdk item when EnableVPCNetworking drifted', () => {
    const plan = buildRevertPlan(disabled, undefined, {
      ...OPTS,
      declaredForLogical: declaredFor(VPC_DECLARED),
    });
    expect(plan.notRevertable).toEqual([]);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]!.kind).toBe('sdk');
    expect(plan.items[0]!.ops.map((o) => o.path).sort()).toEqual([
      '/EnableIAMDatabaseAuthentication',
      '/EnableInternetAccessGateway',
      '/EnableVPCNetworking',
    ]);
    expect(resolveSdkWriter(T, plan.items[0]!.ops)).toBe(writer);
  });

  it('the declared VpcSecurityGroupIds drift (empty outside a VPC) joins the same sdk item', () => {
    // Live: as its own Cloud Control item it is rejected ("VPC networking is disabled but you
    // specified a VpcSecurityGroupIds parameter"), so it must ride the networking call.
    const sg = F('VpcSecurityGroupIds', [], { tier: 'declared', desired: ['sg-0123'] });
    const plan = buildRevertPlan([sg, ...disabled], undefined, {
      ...OPTS,
      declaredForLogical: declaredFor(VPC_DECLARED),
    });
    expect(plan.notRevertable).toEqual([]);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]!.kind).toBe('sdk');
    expect(plan.items[0]!.ops.map((o) => o.path)).toContain('/VpcSecurityGroupIds');
  });

  it('a lone VpcSecurityGroupIds drift (no VPC-mode change) stays on Cloud Control', () => {
    const sg = F('VpcSecurityGroupIds', ['sg-x'], { tier: 'declared', desired: ['sg-0123'] });
    const plan = buildRevertPlan([sg], undefined, {
      ...OPTS,
      declaredForLogical: declaredFor(VPC_DECLARED),
    });
    expect(plan.items.map((i) => i.kind)).toEqual(['cc']);
  });

  it('a non-networking finding on the same cluster stays a separate Cloud Control item', () => {
    const plan = buildRevertPlan([...disabled, F('Port', 5433)], undefined, {
      ...OPTS,
      declaredForLogical: declaredFor(VPC_DECLARED),
    });
    expect(plan.items.map((i) => i.kind).sort()).toEqual(['cc', 'sdk']);
    expect(plan.items.find((i) => i.kind === 'cc')!.ops.map((o) => o.path)).toEqual(['/Port']);
  });

  it('a lone IAM-auth drift (no VPC-mode change) stays on Cloud Control', () => {
    const plan = buildRevertPlan([F('EnableIAMDatabaseAuthentication', true)], undefined, {
      ...OPTS,
      declaredForLogical: declaredFor(VPC_DECLARED),
    });
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]!.kind).toBe('cc');
  });

  it('a Secrets Manager-managed cluster is reported not-revertable with the manual command', () => {
    const plan = buildRevertPlan(disabled, undefined, {
      ...OPTS,
      declaredForLogical: declaredFor({
        ...VPC_DECLARED,
        MasterUserPassword: undefined,
        ManageMasterUserPassword: true,
      }),
    });
    expect(plan.items).toEqual([]);
    expect(plan.notRevertable).toHaveLength(3);
    for (const n of plan.notRevertable) {
      expect(n.reason).toMatch(/Secrets Manager/);
      expect(n.reason).toContain('--db-subnet-group-name stack-subnets-xyz');
      expect(n.reason).toContain('--no-enable-iam-database-authentication');
    }
  });

  it('express cluster moved into a VPC: one sdk item whose ops ADD the derived gateway-mode values', () => {
    const plan = buildRevertPlan(
      [
        F('EnableVPCNetworking', true),
        F('EnableInternetAccessGateway', false),
        F('EnableIAMDatabaseAuthentication', false),
      ],
      undefined,
      { ...OPTS, declaredForLogical: declaredFor(EXPRESS_DECLARED) }
    );
    expect(plan.notRevertable).toEqual([]);
    expect(plan.items).toHaveLength(1);
    expect(plan.items[0]!.kind).toBe('sdk');
    const byPath = Object.fromEntries(plan.items[0]!.ops.map((o) => [o.path, [o.op, o.value]]));
    expect(byPath).toEqual({
      '/EnableVPCNetworking': ['add', false],
      '/EnableInternetAccessGateway': ['add', true],
      '/EnableIAMDatabaseAuthentication': ['add', true],
    });
  });
});
