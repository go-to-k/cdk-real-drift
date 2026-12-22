import type { CloudFormationClient as CFNClientType } from '@aws-sdk/client-cloudformation';
import { CloudControlClient, GetResourceCommand } from '@aws-sdk/client-cloudcontrol';
import {
  CloudFormationClient,
  DescribeStacksCommand,
  DescribeTypeCommand,
  GetTemplateCommand,
  ListStackResourcesCommand,
} from '@aws-sdk/client-cloudformation';
import { mockClient } from 'aws-sdk-client-mock';
import { describe, expect, it, vi } from 'vite-plus/test';
import { gatherFindings } from '../src/commands/gather.js';
import { getSchemaInfoResult } from '../src/schema/schema-strip.js';

function fakeClient(region: string, send: () => Promise<unknown>): CFNClientType {
  return {
    config: { region: () => Promise.resolve(region) },
    send,
  } as unknown as CFNClientType;
}

describe('getSchemaInfoResult failure signal (#1067)', () => {
  it('reports failed:true on a DescribeType failure and failed:false on success', async () => {
    const resourceType = 'AWS::Foo::Signal1067';
    const region = 'eu-central-1';
    const schema = { properties: { A: { type: 'string' } }, readOnlyProperties: ['/properties/A'] };
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('ThrottlingException'))
      .mockResolvedValue({ Schema: JSON.stringify(schema) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    const failed = await getSchemaInfoResult(client, resourceType);
    expect(failed.failed).toBe(true);
    expect(failed.info.readOnly.has('A')).toBe(false);

    const ok = await getSchemaInfoResult(client, resourceType);
    expect(ok.failed).toBe(false);
    expect(ok.info.readOnly.has('A')).toBe(true);
  });
});

describe('gather does not cache a DescribeType failure in the per-run schemas map (#1067)', () => {
  it('re-fetches for a later resource of the same type after an earlier fetch failed', async () => {
    const ids = ['Q1', 'Q2'];
    const cfn = mockClient(CloudFormationClient);
    cfn.on(GetTemplateCommand).resolves({
      TemplateBody: JSON.stringify({
        Resources: Object.fromEntries(
          ids.map((id) => [id, { Type: 'AWS::SQS::Queue', Properties: { QueueName: `${id}-q` } }])
        ),
      }),
    });
    cfn.on(ListStackResourcesCommand).resolves({
      StackResourceSummaries: ids.map((id) => ({
        LogicalResourceId: id,
        PhysicalResourceId: `${id}-phys`,
        ResourceType: 'AWS::SQS::Queue',
        LastUpdatedTimestamp: new Date(0),
        ResourceStatus: 'CREATE_COMPLETE' as const,
      })),
    });
    cfn.on(DescribeStacksCommand).resolves({
      Stacks: [
        {
          StackId: 'arn:aws:cloudformation:us-east-1:111122223333:stack/S/x',
          StackName: 'S',
          CreationTime: new Date(0),
          StackStatus: 'CREATE_COMPLETE',
          Parameters: [],
        },
      ],
    });
    const okSchema = JSON.stringify({
      properties: { QueueName: { type: 'string' }, ReadOnlyAttr: { type: 'string' } },
      readOnlyProperties: ['/properties/ReadOnlyAttr'],
    });
    const describeType = vi
      .fn()
      .mockRejectedValueOnce(new Error('ThrottlingException'))
      .mockResolvedValue({ Schema: okSchema });
    cfn.on(DescribeTypeCommand).callsFake(describeType);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const cc = mockClient(CloudControlClient);
    cc.on(GetResourceCommand).callsFake((input: { Identifier: string }) => {
      const id = String(input.Identifier).replace('-phys', '');
      return Promise.resolve({
        ResourceDescription: {
          Identifier: input.Identifier,
          Properties: JSON.stringify({ QueueName: `${id}-q`, ReadOnlyAttr: `${id}-ro` }),
        },
      });
    });

    const { findings } = await gatherFindings('S', 'us-east-1');

    expect(describeType).toHaveBeenCalledTimes(2);

    expect(
      findings.some(
        (f) => f.logicalId === 'Q1' && f.tier === 'undeclared' && f.path === 'ReadOnlyAttr'
      )
    ).toBe(false);
    expect(
      findings.some(
        (f) =>
          f.logicalId === 'Q1' &&
          f.tier === 'skipped' &&
          f.note === 'schema unavailable (DescribeType failed) — coverage incomplete'
      )
    ).toBe(true);
    expect(
      findings.some(
        (f) => f.logicalId === 'Q2' && f.tier === 'undeclared' && f.path === 'ReadOnlyAttr'
      )
    ).toBe(false);
  });
});
