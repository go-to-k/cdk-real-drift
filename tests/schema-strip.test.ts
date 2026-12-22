import type { CloudFormationClient } from '@aws-sdk/client-cloudformation';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { describeTypeFailedWarning, getSchemaInfo } from '../src/schema/schema-strip.js';

function fakeClient(region: string, send: () => Promise<unknown>): CloudFormationClient {
  return {
    config: { region: () => Promise.resolve(region) },
    send,
  } as unknown as CloudFormationClient;
}

describe('getSchemaInfo DescribeType failure handling (#751)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does NOT cache a DescribeType failure — a later call re-fetches the real schema', async () => {
    const resourceType = 'AWS::Foo::Failure751Bar';
    const region = 'eu-west-1';
    const schema = {
      properties: { Secret: { type: 'string' }, Name: { type: 'string' } },
      writeOnlyProperties: ['/properties/Secret'],
    };
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error('AccessDeniedException'))
      .mockResolvedValue({ Schema: JSON.stringify(schema) });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    const first = await getSchemaInfo(client, resourceType);
    expect(first.writeOnly.has('Secret')).toBe(false);

    const second = await getSchemaInfo(client, resourceType);
    expect(second.writeOnly.has('Secret')).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('warns ONCE per type+region across repeated failures (no spam)', async () => {
    const resourceType = 'AWS::Foo::Failure751Warn';
    const region = 'us-west-2';
    const send = vi.fn().mockRejectedValue(new Error('ThrottlingException'));
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    await getSchemaInfo(client, resourceType);
    await getSchemaInfo(client, resourceType);
    await getSchemaInfo(client, resourceType);

    const warnCalls = errSpy.mock.calls.filter((c) =>
      String(c[0]).includes('cloudformation:DescribeType failed')
    );
    expect(warnCalls.length).toBe(1);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('caches a successful schema (no re-fetch on the second call)', async () => {
    const resourceType = 'AWS::Foo::Success751';
    const region = 'ap-southeast-2';
    const schema = { properties: { A: { type: 'string' } }, readOnlyProperties: ['/properties/A'] };
    const send = vi.fn().mockResolvedValue({ Schema: JSON.stringify(schema) });

    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    const first = await getSchemaInfo(client, resourceType);
    const second = await getSchemaInfo(client, resourceType);
    expect(first.readOnly.has('A')).toBe(true);
    expect(second.readOnly.has('A')).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('describeTypeFailedWarning names the type and region', () => {
    const msg = describeTypeFailedWarning('AWS::S3::Bucket', 'us-east-1');
    expect(msg).toContain('us-east-1');
    expect(msg).toContain('AWS::S3::Bucket');
    expect(msg).toContain('cloudformation:DescribeType');
  });
});

describe('pointerToDotted tolerates a no-leading-slash properties/ pointer (#1311)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keys a no-leading-slash propertyTransform under the real model path, not `properties.*`', async () => {
    const resourceType = 'AWS::SimSpaceWeaver::Simulation1311';
    const region = 'us-east-1';
    const schema = {
      properties: { MaximumDuration: { type: 'string' } },
      // No leading slash on purpose: this reproduces a typo'd registry schema key.
      propertyTransform: { 'properties/MaximumDuration': '$uppercase(MaximumDuration)' },
    };
    const send = vi.fn().mockResolvedValue({ Schema: JSON.stringify(schema) });
    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    const info = await getSchemaInfo(client, resourceType);

    expect(info.propertyTransforms?.['MaximumDuration']).toBe('$uppercase(MaximumDuration)');
    expect(info.propertyTransforms?.['properties.MaximumDuration']).toBeUndefined();
  });

  it('still strips a normal leading-slash `/properties/Foo` readOnly/writeOnly pointer', async () => {
    const resourceType = 'AWS::Foo::Slash1311';
    const region = 'eu-west-1';
    const schema = {
      properties: { Id: { type: 'string' }, Secret: { type: 'string' } },
      readOnlyProperties: ['/properties/Id'],
      writeOnlyProperties: ['/properties/Secret'],
      // `properties/Id` omits the leading slash on purpose.
      createOnlyProperties: ['properties/Id'],
    };
    const send = vi.fn().mockResolvedValue({ Schema: JSON.stringify(schema) });
    const client = fakeClient(region, send as unknown as () => Promise<unknown>);

    const info = await getSchemaInfo(client, resourceType);

    expect(info.readOnly.has('Id')).toBe(true);
    expect(info.writeOnly.has('Secret')).toBe(true);
    expect(info.createOnly.has('Id')).toBe(true);
    expect(info.createOnly.has('properties')).toBe(false);
  });
});
