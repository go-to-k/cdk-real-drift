// #2004: pins the shared schema walk (walkSchemaNodes) on REAL registry schema bodies
// (ap-northeast-1 DescribeType, committed under tests/fixtures/schemas/), so a regression in
// the walk shows up in the default paths, the free-form map paths and the nested property
// paths it feeds. Refresh the expectations only together with the fixture.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { applyBaseline, type BaselineFile, toSchemaPath } from '../src/baseline/baseline-file.js';
import {
  type CorpusCase,
  decodeUnresolved,
  reviveOpts,
  reviveSchema,
} from '../src/corpus/record.js';
import { classifyResource } from '../src/diff/classify.js';
import { parseSchema } from '../src/schema/schema-strip.js';
import type { DesiredResource } from '../src/types.js';

const EXPECTED: Record<
  string,
  { defaultPaths: Record<string, unknown>; freeFormMapPaths: string[]; propertyPaths: string[] }
> = {
  'AWS::RDS::DBCluster': {
    defaultPaths: {
      BackupRetentionPeriod: 1,
    },
    freeFormMapPaths: [],
    propertyPaths: [
      'AssociatedRoles.*.FeatureName',
      'AssociatedRoles.*.RoleArn',
      'Endpoint.Address',
      'Endpoint.Port',
      'MasterUserSecret.KmsKeyId',
      'MasterUserSecret.SecretArn',
      'ReadEndpoint.Address',
      'ScalingConfiguration.AutoPause',
      'ScalingConfiguration.MaxCapacity',
      'ScalingConfiguration.MinCapacity',
      'ScalingConfiguration.SecondsBeforeTimeout',
      'ScalingConfiguration.SecondsUntilAutoPause',
      'ScalingConfiguration.TimeoutAction',
      'ServerlessV2ScalingConfiguration.MaxCapacity',
      'ServerlessV2ScalingConfiguration.MinCapacity',
      'ServerlessV2ScalingConfiguration.SecondsUntilAutoPause',
      'Tags.*.Key',
      'Tags.*.Value',
    ],
  },
  'AWS::IAM::Role': {
    defaultPaths: {
      Path: '/',
    },
    freeFormMapPaths: [],
    propertyPaths: [
      'AssumeRolePolicyDocument.**',
      'Policies.*.PolicyDocument',
      'Policies.*.PolicyDocument.**',
      'Policies.*.PolicyName',
      'Tags.*.Key',
      'Tags.*.Value',
    ],
  },
  'AWS::Lambda::Function': {
    defaultPaths: {
      'DurableConfig.RetentionPeriodInDays': 14,
    },
    freeFormMapPaths: ['Environment.Variables'],
    propertyPaths: [
      'AcceleratorConfig.AcceleratorMemorySize',
      'CapacityProviderConfig.LambdaManagedInstancesCapacityProviderConfig',
      'CapacityProviderConfig.LambdaManagedInstancesCapacityProviderConfig.CapacityProviderArn',
      'CapacityProviderConfig.LambdaManagedInstancesCapacityProviderConfig.ExecutionEnvironmentMemoryGiBPerVCpu',
      'CapacityProviderConfig.LambdaManagedInstancesCapacityProviderConfig.PerExecutionEnvironmentMaxConcurrency',
      'Code.ImageUri',
      'Code.S3Bucket',
      'Code.S3Key',
      'Code.S3ObjectStorageMode',
      'Code.S3ObjectVersion',
      'Code.SourceKMSKeyArn',
      'Code.ZipFile',
      'DeadLetterConfig.TargetArn',
      'DurableConfig.ExecutionTimeout',
      'DurableConfig.KMSKeyArn',
      'DurableConfig.RetentionPeriodInDays',
      'Environment.Variables',
      'Environment.Variables.**',
      'EphemeralStorage.Size',
      'FileSystemConfigs.*.Arn',
      'FileSystemConfigs.*.LocalMountPath',
      'FileSystemConfigs.*.S3FilesConfig',
      'FileSystemConfigs.*.S3FilesConfig.DirectS3Read',
      'FunctionScalingConfig.MaxExecutionEnvironments',
      'FunctionScalingConfig.MinExecutionEnvironments',
      'ImageConfig.Command',
      'ImageConfig.EntryPoint',
      'ImageConfig.WorkingDirectory',
      'LoggingConfig.ApplicationLogLevel',
      'LoggingConfig.LogFormat',
      'LoggingConfig.LogGroup',
      'LoggingConfig.SystemLogLevel',
      'RuntimeConfig.RuntimeAlias',
      'RuntimeConfig.RuntimeArn',
      'RuntimeManagementConfig.RuntimeVersionArn',
      'RuntimeManagementConfig.UpdateRuntimeOn',
      'SnapStart.ApplyOn',
      'SnapStartResponse.ApplyOn',
      'SnapStartResponse.OptimizationStatus',
      'Tags.*.Key',
      'Tags.*.Value',
      'TenancyConfig.TenantIsolationMode',
      'TracingConfig.Mode',
      'VpcConfig.Ipv6AllowedForDualStack',
      'VpcConfig.SecurityGroupIds',
      'VpcConfig.SubnetIds',
    ],
  },
};

describe('#2004 schema walk on real registry schemas', () => {
  it.each(Object.keys(EXPECTED))('%s', (type) => {
    const file = join(
      import.meta.dirname,
      'fixtures',
      'schemas',
      `${type.replaceAll('::', '__')}.json`
    );
    const info = parseSchema(readFileSync(file, 'utf8'));
    const want = EXPECTED[type]!;
    expect(info.defaultPaths).toEqual(want.defaultPaths);
    expect(info.freeFormMapPaths).toEqual(want.freeFormMapPaths);
    expect(info.propertyPaths).toEqual(want.propertyPaths);
  });
});

describe('#2004 nested: a real classified finding path maps onto the real schema paths', () => {
  it('Aurora Serverless v2 SecondsUntilAutoPause added under the declared scaling object', () => {
    const c = JSON.parse(
      readFileSync(
        join(import.meta.dirname, 'corpus', 'AWS__RDS__DBCluster.HuntAuroraPgSv2E3DC79F1.json'),
        'utf8'
      )
    ) as CorpusCase;
    const resource = { ...c.resource, declared: decodeUnresolved(c.resource.declared) };
    const live = structuredClone(c.liveRaw) as Record<string, Record<string, unknown>>;
    live.ServerlessV2ScalingConfiguration!.SecondsUntilAutoPause = 600; // not the 300 default
    const findings = classifyResource(
      resource as DesiredResource,
      live,
      reviveSchema(c.schema),
      reviveOpts(c.opts)
    );
    const f = findings.find((x) => x.path.endsWith('SecondsUntilAutoPause'))!;
    expect(f.tier).toBe('undeclared');
    expect(f.path).toBe('ServerlessV2ScalingConfiguration.SecondsUntilAutoPause');
    const real = parseSchema(
      readFileSync(
        join(import.meta.dirname, 'fixtures', 'schemas', 'AWS__RDS__DBCluster.json'),
        'utf8'
      )
    );
    expect(real.propertyPaths).toContain(toSchemaPath(f.path));
    const type = 'AWS::RDS::DBCluster';
    const opts = {
      currentSchemaProperties: { [type]: real.propertyNames! },
      currentSchemaPropertyPaths: { [type]: real.propertyPaths! },
    };
    const baseline = (paths: string[]): BaselineFile => ({
      schemaVersion: 2,
      stackName: 's',
      region: 'r',
      accountId: '111122223333',
      capturedAt: '',
      templateHash: '',
      recorded: [],
      completeResources: [f.logicalId],
      schemaProperties: { [type]: real.propertyNames! },
      schemaPropertyPaths: { [type]: paths },
    });
    const before = real.propertyPaths!.filter((p) => p !== toSchemaPath(f.path));
    expect(applyBaseline([f], baseline(before), opts)[0]!.newSchemaProperty).toBe(true);
    const after = applyBaseline([f], baseline(real.propertyPaths!), opts)[0]!;
    expect(after.newSchemaProperty).toBeUndefined();
    expect(after.note).toBe('appeared since record');
  });
});
