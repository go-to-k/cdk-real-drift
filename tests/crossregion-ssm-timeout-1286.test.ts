import {
  CloudFormationClient,
  DescribeStacksCommand,
  GetTemplateCommand,
  ListStackResourcesCommand,
} from '@aws-sdk/client-cloudformation';
import { mockClient } from 'aws-sdk-client-mock';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  CLIENT_TIMEOUTS,
  PROXY_ENV_VARS,
  READ_RETRY,
  resetProxyConfig,
} from '../src/read/client-config.js';

const captured = vi.hoisted(() => ({ configs: [] as Record<string, unknown>[] }));

vi.mock('@aws-sdk/client-ssm', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@aws-sdk/client-ssm')>();
  return {
    ...actual,
    SSMClient: class {
      config: Record<string, unknown>;
      constructor(cfg: Record<string, unknown>) {
        captured.configs.push(cfg);
        this.config = cfg;
      }
      send() {
        return Promise.resolve({
          Parameters: [{ Name: '/cdk/exports/MyCertArn', Value: CERT_ARN }],
        });
      }
      destroy() {}
    },
  };
});

const { loadDesired } = await import('../src/desired/template-adapter.js');

const CERT_ARN = 'arn:aws:acm:us-east-1:111122223333:certificate/live-cert';

const template = {
  Resources: {
    Reader: { Type: 'Custom::CrossRegionExportReader' },
    Dist: {
      Type: 'AWS::CloudFront::Distribution',
      Properties: {
        ViewerCertificate: {
          AcmCertificateArn: { 'Fn::GetAtt': ['Reader', '/cdk/exports/MyCertArn'] },
        },
      },
    },
  },
};

// Unique account per test: the module-level prefetch cache would otherwise skip constructing a new
// SSMClient.
function mockCfn(account: string): CloudFormationClient {
  const cfn = mockClient(CloudFormationClient);
  cfn.on(GetTemplateCommand).resolves({ TemplateBody: JSON.stringify(template) });
  cfn.on(ListStackResourcesCommand).resolves({
    StackResourceSummaries: [
      {
        LogicalResourceId: 'Dist',
        PhysicalResourceId: 'dist-phys',
        ResourceType: 'AWS::CloudFront::Distribution',
        LastUpdatedTimestamp: new Date(0),
        ResourceStatus: 'CREATE_COMPLETE',
      },
      {
        LogicalResourceId: 'Reader',
        PhysicalResourceId: 'reader-phys',
        ResourceType: 'Custom::CrossRegionExportReader',
        LastUpdatedTimestamp: new Date(0),
        ResourceStatus: 'CREATE_COMPLETE',
      },
    ],
  });
  cfn.on(DescribeStacksCommand).resolves({
    Stacks: [
      {
        StackId: `arn:aws:cloudformation:eu-west-1:${account}:stack/S/x`,
        StackName: 'S',
        CreationTime: new Date(0),
        StackStatus: 'CREATE_COMPLETE',
        Parameters: [],
      },
    ],
  });
  return cfn as unknown as CloudFormationClient;
}

describe('#1286 crossRegion SSM prefetch client gets READ_RETRY (timeouts + adaptive retry)', () => {
  // The requestHandler identity asserts hold only unproxied: under a proxy the getter mints a
  // fresh handler per read.
  const savedProxyEnv: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const name of PROXY_ENV_VARS) {
      savedProxyEnv[name] = process.env[name];
      delete process.env[name];
    }
    resetProxyConfig();
  });
  afterEach(() => {
    for (const name of PROXY_ENV_VARS) {
      const value = savedProxyEnv[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    resetProxyConfig();
  });
  beforeEach(() => {
    captured.configs.length = 0;
  });

  it('constructs the prefetch SSMClient WITH the READ_RETRY timeouts + retry budget', async () => {
    const cfn = mockCfn('100000000001');
    await loadDesired(cfn, 'S', 'eu-west-1');

    expect(captured.configs.length).toBeGreaterThanOrEqual(1);
    const cfg = captured.configs[captured.configs.length - 1];

    expect(cfg.maxAttempts).toBe(READ_RETRY.maxAttempts);
    expect(cfg.retryMode).toBe(READ_RETRY.retryMode);
    expect(cfg.requestHandler).toBe(CLIENT_TIMEOUTS.requestHandler);
    expect(cfg.region).toBe('eu-west-1');
  });

  it('preserves the explicit CFn credentials — they win over READ_RETRY.credentials (--profile precedence)', async () => {
    const explicitCreds = async () => ({
      accessKeyId: 'AKIAEXPLICIT',
      secretAccessKey: 'explicit-secret',
    });
    const cfn = mockClient(CloudFormationClient);
    cfn.on(GetTemplateCommand).resolves({ TemplateBody: JSON.stringify(template) });
    cfn.on(ListStackResourcesCommand).resolves({
      StackResourceSummaries: [
        {
          LogicalResourceId: 'Dist',
          PhysicalResourceId: 'dist-phys',
          ResourceType: 'AWS::CloudFront::Distribution',
          LastUpdatedTimestamp: new Date(0),
          ResourceStatus: 'CREATE_COMPLETE',
        },
        {
          LogicalResourceId: 'Reader',
          PhysicalResourceId: 'reader-phys',
          ResourceType: 'Custom::CrossRegionExportReader',
          LastUpdatedTimestamp: new Date(0),
          ResourceStatus: 'CREATE_COMPLETE',
        },
      ],
    });
    cfn.on(DescribeStacksCommand).resolves({
      Stacks: [
        {
          StackId: 'arn:aws:cloudformation:eu-west-1:100000000002:stack/S/x',
          StackName: 'S',
          CreationTime: new Date(0),
          StackStatus: 'CREATE_COMPLETE',
          Parameters: [],
        },
      ],
    });
    (cfn as unknown as { config: { credentials: unknown } }).config = {
      credentials: explicitCreds,
    };

    await loadDesired(cfn as unknown as CloudFormationClient, 'S', 'eu-west-1');

    expect(captured.configs.length).toBeGreaterThanOrEqual(1);
    const cfg = captured.configs[captured.configs.length - 1];
    expect(cfg.credentials).toBe(explicitCreds);
    expect(cfg.credentials).not.toBe(READ_RETRY.credentials);
    expect(cfg.maxAttempts).toBe(READ_RETRY.maxAttempts);
    expect(cfg.retryMode).toBe(READ_RETRY.retryMode);
    expect(cfg.requestHandler).toBe(CLIENT_TIMEOUTS.requestHandler);
  });
});
