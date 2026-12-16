import {
  type DBCluster,
  DescribeDBClustersCommand,
  ModifyDBClusterCommand,
  RDSClient,
} from '@aws-sdk/client-rds';
import { mockClient } from 'aws-sdk-client-mock';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  availableActions,
  filterRevertPlan,
  formatPlan,
  realOpCount,
} from '../src/commands/stack-actions.js';
import { UNRESOLVED } from '../src/normalize/intrinsic-resolver.js';
import type { OverrideCtx } from '../src/read/overrides.js';
import { buildRevertPlan, type PatchOp, type RevertPlan } from '../src/revert/plan.js';
import {
  rdsClusterNetworkingFinalize,
  resolveSdkWriter,
  SDK_GROUP_WRITERS,
} from '../src/revert/writers.js';
import type { Finding, SchemaInfo } from '../src/types.js';

// #2005: an out-of-band move of an Aurora PostgreSQL cluster between VPC networking and
// internet-access-gateway mode is reverted as ONE atomic ModifyDBCluster: the plan names
// every property the call writes, each guarded one carries its check-time value, and the
// writer writes exactly the planned ops (a partial selection refuses).

const rds = mockClient(RDSClient);
const T = 'AWS::RDS::DBCluster';
const ID = 'stack-cluster-abc';
const REGION = 'ap-northeast-1';
const PW = 'Literal-Pass-123';
const writer = SDK_GROUP_WRITERS[T]!.writer;

const VPC_DECLARED: Record<string, unknown> = {
  Engine: 'aurora-postgresql',
  DBSubnetGroupName: 'stack-subnets-xyz',
  MasterUsername: 'cdkrd',
  MasterUserPassword: PW,
  VpcSecurityGroupIds: ['sg-0123'],
};
const EXPRESS_DECLARED: Record<string, unknown> = {
  Engine: 'aurora-postgresql',
  WithExpressConfiguration: true,
};
// Raw live (Cloud Control) models at check time.
const GATEWAY_RAW = {
  EnableVPCNetworking: false,
  EnableInternetAccessGateway: true,
  EnableIAMDatabaseAuthentication: true,
  VpcSecurityGroupIds: [],
  DBSubnetGroupName: 'stack-subnets-xyz',
};
const VPC_RAW = {
  EnableVPCNetworking: true,
  EnableInternetAccessGateway: false,
  EnableIAMDatabaseAuthentication: false,
  VpcSecurityGroupIds: ['sg-user'],
  DBSubnetGroupName: 'user-subnets',
};
// The same states as DescribeDBClusters reports them.
const GATEWAY_LIVE: Partial<DBCluster> = {
  VPCNetworkingEnabled: false,
  InternetAccessGatewayEnabled: true,
  IAMDatabaseAuthenticationEnabled: true,
  VpcSecurityGroups: [],
  DBSubnetGroup: 'stack-subnets-xyz',
};
const VPC_LIVE: Partial<DBCluster> = {
  VPCNetworkingEnabled: true,
  InternetAccessGatewayEnabled: false,
  IAMDatabaseAuthenticationEnabled: false,
  VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-user', Status: 'active' }],
  DBSubnetGroup: 'user-subnets',
};

const ctx = (declared: Record<string, unknown>): OverrideCtx => ({
  physicalId: ID,
  declared,
  region: REGION,
  accountId: '123456789012',
  resourceType: T,
});
const describes = (c: Partial<DBCluster>): void => {
  rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [{ DBClusterIdentifier: ID, ...c }] });
};
const F = (path: string, actual: unknown, over: Partial<Finding> = {}): Finding => ({
  tier: 'undeclared',
  logicalId: 'Cluster',
  physicalId: ID,
  resourceType: T,
  path,
  actual,
  ...over,
});
const disabled = (): Finding[] => [
  F('EnableInternetAccessGateway', true),
  F('EnableVPCNetworking', false),
  F('EnableIAMDatabaseAuthentication', true),
];
const movedIntoVpc = (): Finding[] => [
  F('EnableVPCNetworking', true),
  F('EnableInternetAccessGateway', false),
  F('EnableIAMDatabaseAuthentication', false),
];
const plan = (
  findings: Finding[],
  declared: Record<string, unknown>,
  liveRaw: Record<string, unknown> | undefined,
  removeUnrecorded = true,
  fullFindings?: Finding[]
): RevertPlan =>
  buildRevertPlan(findings, undefined, {
    removeUnrecorded,
    ...(fullFindings && { fullFindings }),
    identity: { accountId: '123456789012', region: REGION },
    declaredForLogical: () => declared,
    ...(liveRaw && { liveByLogical: new Map([['Cluster', liveRaw]]) }),
  });
const onlyOps = (p: RevertPlan): PatchOp[] => {
  expect(p.notRevertable).toEqual([]);
  expect(p.items).toHaveLength(1);
  expect(p.items[0]!.kind).toBe('sdk');
  return p.items[0]!.ops;
};
const errorOf = (p: Promise<unknown>): Promise<string | undefined> =>
  p.then(
    () => undefined,
    (e: Error) => e.message
  );

beforeEach(() => rds.reset());

describe('plan: one atomic item naming every write (#2005)', () => {
  it('VPC restore lists the implied writes, including the password re-send', () => {
    const p = plan(disabled(), VPC_DECLARED, GATEWAY_RAW);
    const ops = onlyOps(p);
    expect(ops.map((o) => o.path).sort()).toEqual([
      '/DBSubnetGroupName',
      '/EnableIAMDatabaseAuthentication',
      '/EnableInternetAccessGateway',
      '/EnableVPCNetworking',
      '/MasterUserAuthenticationType',
      '/MasterUserPassword',
      '/VpcSecurityGroupIds',
    ]);
    const text = formatPlan('S', REGION, p, { verbose: false }).join('\n');
    expect(text).toContain("MasterUserPassword -> re-send the template's literal");
    expect(text).toContain('master-user auth -> password');
    expect(text).toContain('DBSubnetGroupName -> stack-subnets-xyz');
    expect(text).toContain('VpcSecurityGroupIds -> ["sg-0123"]');
    expect(text).not.toContain(PW);
    // the password itself is never carried on an op
    expect(JSON.stringify(ops)).not.toContain(PW);
    const trigger = ops.find((o) => o.path === '/EnableVPCNetworking')!;
    expect(trigger.atomicPaths?.sort()).toEqual(ops.map((o) => o.path).sort());
    expect(resolveSdkWriter(T, ops)).toBe(writer);
    // the confirm / dry-run count includes the implied writes
    expect(realOpCount(p)).toBe(7);
  });

  it('undeclared security groups: the plan says RDS attaches the VPC default group', () => {
    const { VpcSecurityGroupIds: _drop, ...noSg } = VPC_DECLARED;
    const text = formatPlan('S', REGION, plan(disabled(), noSg, GATEWAY_RAW), {
      verbose: false,
    }).join('\n');
    expect(text).toContain('RDS attaches the VPC default security group');
  });

  it('a declared iam-db-auth master user restores without a password', () => {
    const { MasterUserPassword: _drop, ...rest } = VPC_DECLARED;
    const ops = onlyOps(
      plan(
        disabled().slice(0, 2),
        { ...rest, MasterUserAuthenticationType: 'iam-db-auth' },
        GATEWAY_RAW
      )
    );
    expect(ops.find((o) => o.path === '/MasterUserAuthenticationType')!.value).toBe('iam-db-auth');
    expect(ops.some((o) => o.path === '/MasterUserPassword')).toBe(false);
  });

  it('the declared VpcSecurityGroupIds drift joins the same item', () => {
    const sg = F('VpcSecurityGroupIds', [], { tier: 'declared', desired: ['sg-0123'] });
    const ops = onlyOps(plan([sg, ...disabled()], VPC_DECLARED, GATEWAY_RAW));
    expect(ops.filter((o) => o.path === '/VpcSecurityGroupIds')).toHaveLength(1);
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
    ['no subnet group', { ...VPC_DECLARED, DBSubnetGroupName: undefined }, /DBSubnetGroupName/],
    [
      'unresolved security groups',
      { ...VPC_DECLARED, VpcSecurityGroupIds: [UNRESOLVED] },
      /VpcSecurityGroupIds do not resolve/,
    ],
  ])('refuses ONCE per resource, with the manual command, when %s', (_n, declared, why) => {
    const p = plan(disabled(), declared, GATEWAY_RAW);
    expect(p.items).toEqual([]);
    expect(p.notRevertable).toHaveLength(1);
    const reason = p.notRevertable[0]!.reason;
    expect(reason).toMatch(why);
    expect(reason).toContain(
      `aws rds modify-db-cluster --region ${REGION} --db-cluster-identifier ${ID} --enable-vpc-networking`
    );
    expect(reason).toContain('--no-enable-iam-database-authentication');
    expect(reason).not.toContain(PW);
  });

  it('the manual command carries the declared security groups (placeholder when unresolved)', () => {
    const resolved = plan(
      disabled(),
      { ...VPC_DECLARED, MasterUserPassword: undefined },
      GATEWAY_RAW
    );
    expect(resolved.notRevertable[0]!.reason).toContain('--vpc-security-group-ids sg-0123');
    const unresolved = plan(
      disabled(),
      { ...VPC_DECLARED, VpcSecurityGroupIds: [UNRESOLVED] },
      GATEWAY_RAW
    );
    expect(unresolved.notRevertable[0]!.reason).toContain(
      '--vpc-security-group-ids <security-group-ids>'
    );
  });

  // A1: a refused member refuses the WHOLE group — it never comes back as an implied write.
  const oneGroupRefusal = (p: RevertPlan, why: RegExp): void => {
    expect(p.items).toEqual([]);
    expect(p.notRevertable).toHaveLength(1);
    expect(p.notRevertable[0]!.reason).toMatch(why);
    expect(p.notRevertable[0]!.reason).toMatch(/nothing is written for any of them/);
  };

  it('A1 an unrecorded trigger without --remove-unrecorded refuses the whole group, SG drift included', () => {
    const sg = F('VpcSecurityGroupIds', [], { tier: 'declared', desired: ['sg-0123'] });
    const unrec = disabled().map((f) => ({ ...f, unrecorded: true }));
    oneGroupRefusal(
      plan([sg, ...unrec], VPC_DECLARED, GATEWAY_RAW, false),
      /EnableVPCNetworking is unrecorded/
    );
  });

  it('A1 VPC restore: recorded trigger + unrecorded SG removal refuses the whole group', () => {
    const { VpcSecurityGroupIds: _drop, ...noSg } = VPC_DECLARED;
    const findings = [
      F('EnableVPCNetworking', false, { desired: true }),
      F('EnableInternetAccessGateway', true, { desired: false }),
      F('VpcSecurityGroupIds', [], { unrecorded: true }),
    ];
    oneGroupRefusal(plan(findings, noSg, GATEWAY_RAW, false), /VpcSecurityGroupIds is unrecorded/);
  });

  it('A1 express: recorded trigger + unrecorded SG finding refuses the whole group (no implied detach)', () => {
    const findings = [
      F('EnableVPCNetworking', true, { desired: false }),
      F('VpcSecurityGroupIds', ['sg-user'], { unrecorded: true }),
    ];
    oneGroupRefusal(
      plan(findings, EXPRESS_DECLARED, VPC_RAW, false),
      /VpcSecurityGroupIds is unrecorded/
    );
  });

  it('A1 an ignored member refuses the whole group', () => {
    const findings = [...disabled(), F('VpcSecurityGroupIds', [], { tier: 'ignored' })];
    oneGroupRefusal(plan(findings, VPC_DECLARED, GATEWAY_RAW), /VpcSecurityGroupIds is ignored/);
  });

  // A2: atomicity is judged on the FULL finding set, before the per-finding selection.
  it('A2 selecting only EnableVPCNetworking refuses at plan time (no implied re-adds)', () => {
    const vpc = disabled().filter((f) => f.path === 'EnableVPCNetworking');
    oneGroupRefusal(
      plan(vpc, VPC_DECLARED, GATEWAY_RAW, true, disabled()),
      /EnableInternetAccessGateway is not selected; EnableIAMDatabaseAuthentication is not selected/
    );
  });

  it('A2 deselecting EnableVPCNetworking never routes the others to Cloud Control', () => {
    const rest = disabled().filter((f) => f.path !== 'EnableVPCNetworking');
    oneGroupRefusal(
      plan(rest, VPC_DECLARED, GATEWAY_RAW, true, disabled()),
      /EnableVPCNetworking is not selected/
    );
  });

  // B1: DBSubnetGroupName is written on every VPC restore, so it is a group member too.
  const subnetDrift = (over: Partial<Finding> = {}): Finding =>
    F('DBSubnetGroupName', 'other-group', {
      tier: 'declared',
      desired: 'stack-subnets-xyz',
      ...over,
    });

  it('B1 an ignored DBSubnetGroupName finding refuses the whole group', () => {
    oneGroupRefusal(
      plan([...disabled(), subnetDrift({ tier: 'ignored' })], VPC_DECLARED, GATEWAY_RAW),
      /DBSubnetGroupName is ignored/
    );
  });

  it('B1 an unselected DBSubnetGroupName finding refuses the whole group', () => {
    const full = [...disabled(), subnetDrift()];
    oneGroupRefusal(
      plan(disabled(), VPC_DECLARED, GATEWAY_RAW, true, full),
      /DBSubnetGroupName is not selected/
    );
  });

  it('B1 a DBSubnetGroupName finding another plan bar refuses (create-only) refuses the whole group', () => {
    const createOnly: SchemaInfo = {
      readOnly: new Set<string>(),
      writeOnly: new Set<string>(),
      createOnly: new Set(['DBSubnetGroupName']),
      readOnlyPaths: [],
      writeOnlyPaths: [],
      createOnlyPaths: ['DBSubnetGroupName'],
      defaults: {},
      defaultPaths: {},
    };
    const p = buildRevertPlan([...disabled(), subnetDrift()], undefined, {
      removeUnrecorded: true,
      schemas: new Map([[T, createOnly]]),
      identity: { accountId: '123456789012', region: REGION },
      declaredForLogical: () => VPC_DECLARED,
      liveByLogical: new Map([['Cluster', GATEWAY_RAW]]),
    });
    oneGroupRefusal(p, /DBSubnetGroupName cannot be reverted/);
  });

  it('B1 a selected declared DBSubnetGroupName drift rides the item (no duplicate implied write)', () => {
    const ops = onlyOps(plan([...disabled(), subnetDrift()], VPC_DECLARED, GATEWAY_RAW));
    expect(ops.filter((o) => o.path === '/DBSubnetGroupName')).toHaveLength(1);
    expect(ops.find((o) => o.path === '/DBSubnetGroupName')!.listed).toBeUndefined();
  });

  it('A2 selecting the whole group still plans one sdk item', () => {
    const ops = onlyOps(plan(disabled(), VPC_DECLARED, GATEWAY_RAW, true, disabled()));
    expect(ops.some((o) => o.path === '/EnableVPCNetworking')).toBe(true);
  });

  it('A2 a selection with none of the group plans nothing for it', () => {
    const p = plan([F('Port', 5433)], VPC_DECLARED, GATEWAY_RAW, true, [
      ...disabled(),
      F('Port', 5433),
    ]);
    expect(p.notRevertable).toEqual([]);
    expect(p.items.map((i) => i.kind)).toEqual(['cc']);
  });

  it('express cluster moved into a VPC: gateway mode, implied flags/auth, the SG remove is consumed', () => {
    const sg = F('VpcSecurityGroupIds', ['sg-user']);
    const ops = onlyOps(plan([sg, F('EnableVPCNetworking', true)], EXPRESS_DECLARED, VPC_RAW));
    const byPath = Object.fromEntries(ops.map((o) => [o.path, [o.op, o.value]]));
    expect(byPath).toEqual({
      '/VpcSecurityGroupIds': ['remove', undefined],
      '/EnableVPCNetworking': ['add', false],
      '/EnableInternetAccessGateway': ['add', true],
      '/EnableIAMDatabaseAuthentication': ['add', true],
      '/MasterUserAuthenticationType': ['add', 'iam-db-auth'],
    });
  });

  it('express cluster without an SG finding: the detach is still listed', () => {
    const ops = onlyOps(plan(movedIntoVpc(), EXPRESS_DECLARED, VPC_RAW));
    const sgOp = ops.find((o) => o.path === '/VpcSecurityGroupIds')!;
    expect(sgOp).toMatchObject({ op: 'remove', listed: true, prior: ['sg-user'] });
  });

  it('a lone IAM-auth or SG drift (no VPC-mode change) stays on Cloud Control', () => {
    expect(
      plan([F('EnableIAMDatabaseAuthentication', true)], VPC_DECLARED, VPC_RAW).items.map(
        (i) => i.kind
      )
    ).toEqual(['cc']);
    const sg = F('VpcSecurityGroupIds', ['sg-x'], { tier: 'declared', desired: ['sg-0123'] });
    expect(plan([sg], VPC_DECLARED, VPC_RAW).items.map((i) => i.kind)).toEqual(['cc']);
  });

  it('a non-networking finding on the same cluster stays a separate Cloud Control item', () => {
    const p = plan([...disabled(), F('Port', 5433)], VPC_DECLARED, GATEWAY_RAW);
    expect(p.items.map((i) => i.kind).sort()).toEqual(['cc', 'sdk']);
  });

  it('availableActions offers Revert for a restorable cluster (declared model threaded)', () => {
    const live = new Map([['Cluster', GATEWAY_RAW as Record<string, unknown>]]);
    const withCtx = availableActions(disabled(), undefined, new Map(), true, {
      declaredForLogical: () => VPC_DECLARED,
      liveByLogical: live,
      identity: { accountId: '123456789012', region: REGION },
    });
    expect(withCtx.revert).toBe(true);
    const managed = availableActions(disabled(), undefined, new Map(), true, {
      declaredForLogical: () => ({
        ...VPC_DECLARED,
        MasterUserPassword: undefined,
        ManageMasterUserPassword: true,
      }),
      liveByLogical: live,
    });
    expect(managed.revert).toBe(false);
  });
});

describe('writer: writes exactly the planned ops (#2005)', () => {
  const vpcRestoreOps = (declared = VPC_DECLARED): PatchOp[] =>
    onlyOps(plan(disabled(), declared, GATEWAY_RAW));

  it('VPC restore: ONE ModifyDBCluster with the subnet group, SGs, auth type and password', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(ctx(VPC_DECLARED), vpcRestoreOps());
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
      MasterUserPassword: PW,
      VpcSecurityGroupIds: ['sg-0123'],
    });
  });

  it('IAM auth recorded ON (no IAM finding): the call leaves IAM auth unchanged', async () => {
    describes(GATEWAY_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    await writer(
      ctx(VPC_DECLARED),
      onlyOps(plan(disabled().slice(0, 2), VPC_DECLARED, GATEWAY_RAW))
    );
    expect(
      rds.commandCalls(ModifyDBClusterCommand)[0]!.args[0].input.EnableIAMDatabaseAuthentication
    ).toBeUndefined();
  });

  it('express restore: gateway mode with iam-db-auth, no password, no SGs', async () => {
    describes(VPC_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    const sg = F('VpcSecurityGroupIds', ['sg-user']);
    await writer(
      ctx(EXPRESS_DECLARED),
      onlyOps(plan([sg, ...movedIntoVpc()], EXPRESS_DECLARED, VPC_RAW))
    );
    expect(rds.commandCalls(ModifyDBClusterCommand)[0]!.args[0].input).toEqual({
      DBClusterIdentifier: ID,
      ApplyImmediately: true,
      EnableVPCNetworking: false,
      EnableInternetAccessGateway: true,
      EnableIAMDatabaseAuthentication: true,
      MasterUserAuthenticationType: 'iam-db-auth',
    });
  });

  it('a partial multiselect pick refuses the item at filter time, before the confirm', () => {
    const p = plan(disabled(), VPC_DECLARED, GATEWAY_RAW);
    const item = p.items[0]!;
    const key = (path: string): string => `${item.logicalId}${item.kind}${path}`;
    const partial = filterRevertPlan(p, new Set([key('/EnableVPCNetworking')]));
    expect(partial.items).toEqual([]);
    expect(partial.notRevertable).toHaveLength(1);
    expect(partial.notRevertable[0]!.reason).toMatch(/select all of their rows or none/);
    // deselecting only the trigger refuses too — the rest never becomes a separate write
    const noTrigger = filterRevertPlan(
      p,
      new Set([key('/EnableInternetAccessGateway'), key('/EnableIAMDatabaseAuthentication')])
    );
    expect(noTrigger.items).toEqual([]);
    const all = filterRevertPlan(
      p,
      new Set(item.ops.filter((o) => !o.contract).map((o) => key(o.path)))
    );
    expect(all.items[0]!.ops).toHaveLength(item.ops.length);
    expect(all.notRevertable).toEqual([]);
  });

  it('a partial op set reaching the writer anyway still refuses without any AWS call', async () => {
    const ops = vpcRestoreOps().filter((o) => o.path !== '/EnableInternetAccessGateway');
    expect(await errorOf(writer(ctx(VPC_DECLARED), ops))).toMatch(/one atomic change/);
    expect(rds.calls()).toHaveLength(0);
  });

  it('B2 express: no SGs at check, one attached at write → abort, no write', async () => {
    const rawNoSg = { ...VPC_RAW, VpcSecurityGroupIds: [] };
    const ops = onlyOps(plan(movedIntoVpc(), EXPRESS_DECLARED, rawNoSg));
    const detach = ops.find((o) => o.path === '/VpcSecurityGroupIds')!;
    expect(detach).toMatchObject({ op: 'remove', listed: true, prior: [] });
    expect(detach.human).toMatch(/none attached at check/);
    describes(VPC_LIVE); // sg-user attached after check
    rds.on(ModifyDBClusterCommand).resolves({});
    expect(await errorOf(writer(ctx(EXPRESS_DECLARED), ops))).toMatch(
      /VpcSecurityGroupIds changed since check/
    );
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('N1 a flag absent at check time does not match a live false (strict compare)', async () => {
    const { EnableIAMDatabaseAuthentication: _drop, ...rawNoIam } = VPC_RAW;
    describes(VPC_LIVE);
    rds.on(ModifyDBClusterCommand).resolves({});
    const ops = onlyOps(plan([F('EnableVPCNetworking', true)], EXPRESS_DECLARED, rawNoIam));
    expect(await errorOf(writer(ctx(EXPRESS_DECLARED), ops))).toMatch(
      /EnableIAMDatabaseAuthentication changed since check/
    );
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('ops that did not come from the planner (no atomicPaths) refuse', async () => {
    const op: PatchOp = { op: 'remove', path: '/EnableVPCNetworking', prior: false, human: '' };
    expect(await errorOf(writer(ctx(VPC_DECLARED), [op]))).toMatch(/one atomic change/);
    expect(rds.calls()).toHaveLength(0);
  });

  it('without the trigger the writer refuses before any AWS call', async () => {
    const ops = vpcRestoreOps().filter((o) => o.path !== '/EnableVPCNetworking');
    expect(await errorOf(writer(ctx(VPC_DECLARED), ops))).toMatch(
      /together with EnableVPCNetworking/
    );
    expect(rds.calls()).toHaveLength(0);
  });

  it.each([
    ['VPC networking', { VPCNetworkingEnabled: true }],
    ['the gateway', { InternetAccessGatewayEnabled: false }],
    ['IAM auth', { IAMDatabaseAuthenticationEnabled: false }],
    ['the security groups', { VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-new' }] }],
    ['the subnet group', { DBSubnetGroup: 'other' }],
  ])('aborts without writing when %s changed since check (VPC restore)', async (_n, change) => {
    describes({ ...GATEWAY_LIVE, ...change });
    rds.on(ModifyDBClusterCommand).resolves({});
    expect(await errorOf(writer(ctx(VPC_DECLARED), vpcRestoreOps()))).toMatch(
      /changed since check/
    );
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('express restore aborts when IAM auth changed since check although there is no IAM finding', async () => {
    describes({ ...VPC_LIVE, IAMDatabaseAuthenticationEnabled: true });
    rds.on(ModifyDBClusterCommand).resolves({});
    const ops = onlyOps(plan([F('EnableVPCNetworking', true)], EXPRESS_DECLARED, VPC_RAW));
    expect(await errorOf(writer(ctx(EXPRESS_DECLARED), ops))).toMatch(
      /EnableIAMDatabaseAuthentication changed since check/
    );
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0);
  });

  it('redacts the declared password from an SDK error message', async () => {
    describes(GATEWAY_LIVE);
    rds
      .on(ModifyDBClusterCommand)
      .rejects(new Error(`InvalidParameterValue: bad MasterUserPassword ${PW} (twice: ${PW})`));
    const msg = await errorOf(writer(ctx(VPC_DECLARED), vpcRestoreOps()));
    expect(msg).toContain('<redacted>');
    expect(msg).not.toContain(PW);
  });

  it('finalize refuses a VpcSecurityGroupIds target that is not the declared list', () => {
    const sg: PatchOp = {
      op: 'add',
      path: '/VpcSecurityGroupIds',
      value: ['sg-other'],
      prior: [],
      human: '',
    };
    const trigger: PatchOp = {
      op: 'remove',
      path: '/EnableVPCNetworking',
      prior: false,
      human: '',
    };
    const r = rdsClusterNetworkingFinalize([trigger, sg], {
      declared: VPC_DECLARED,
      liveRaw: GATEWAY_RAW,
      physicalId: ID,
      region: REGION,
    });
    expect('refuse' in r && r.refuse).toMatch(/not the resolved declared list/);
  });
});
