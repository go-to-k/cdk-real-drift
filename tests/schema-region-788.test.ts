import type { CloudFormationClient } from '@aws-sdk/client-cloudformation';
import { describe, expect, it } from 'vite-plus/test';
import { getSchemaInfo } from '../src/schema/schema-strip.js';

function fakeClient(region: string, schema: unknown): CloudFormationClient {
  return {
    config: { region: () => Promise.resolve(region) },
    send: () => Promise.resolve({ Schema: JSON.stringify(schema) }),
  } as unknown as CloudFormationClient;
}

describe('getSchemaInfo region-aware cache (#788)', () => {
  it('does not leak region A schema to region B for the same resourceType', async () => {
    const resourceType = 'AWS::Foo::Region788Bar';
    const schemaEast = {
      properties: { Foo: { type: 'string' }, Baz: { type: 'string' } },
      writeOnlyProperties: ['/properties/Foo'],
    };
    const schemaTokyo = {
      properties: { Foo: { type: 'string' }, Baz: { type: 'string' } },
      writeOnlyProperties: [],
    };

    const clientEast = fakeClient('us-east-1', schemaEast);
    const clientTokyo = fakeClient('ap-northeast-1', schemaTokyo);

    const east = await getSchemaInfo(clientEast, resourceType);
    expect(east.writeOnly.has('Foo')).toBe(true);

    const tokyo = await getSchemaInfo(clientTokyo, resourceType);
    expect(tokyo.writeOnly.has('Foo')).toBe(false);

    const eastAgain = await getSchemaInfo(clientEast, resourceType);
    expect(eastAgain.writeOnly.has('Foo')).toBe(true);
  });
});
