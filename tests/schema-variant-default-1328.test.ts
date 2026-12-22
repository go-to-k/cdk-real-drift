import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import { parseSchema } from '../src/schema/schema-strip.js';
import type { DesiredResource, Finding } from '../src/types.js';

const GATEWAY_SCHEMA_JSON = JSON.stringify({
  typeName: 'AWS::BedrockAgentCore::Gateway',
  properties: {
    Name: { type: 'string' },
    ProtocolType: {
      allOf: [{ $ref: '#/definitions/GatewayProtocolType' }, { default: 'MCP' }],
    },
  },
  definitions: {
    GatewayProtocolType: { type: 'string', enum: ['MCP'] },
  },
});

const tier = (fs: Finding[], t: string) =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();

const mk = (declared: Record<string, unknown>): DesiredResource => ({
  logicalId: 'Gateway',
  resourceType: 'AWS::BedrockAgentCore::Gateway',
  physicalId: 'test-gateway',
  declared,
});

describe('#1328 variant-wrapped top-level default folds via defaultPaths', () => {
  it('parseSchema records the allOf-wrapped default under defaultPaths (and defaults)', () => {
    const info = parseSchema(GATEWAY_SCHEMA_JSON);
    expect(info.defaultPaths.ProtocolType).toBe('MCP');
    expect(info.defaults.ProtocolType).toBe('MCP');
  });

  it('does NOT surface an undeclared ProtocolType equal to the schema default (folds atDefault)', () => {
    const schema = parseSchema(GATEWAY_SCHEMA_JSON);
    const res = mk({ Name: 'my-gw' });
    const f = classifyResource(res, { Name: 'my-gw', ProtocolType: 'MCP' }, schema, {});
    expect(tier(f, 'atDefault')).toContain('ProtocolType');
    expect(tier(f, 'undeclared')).not.toContain('ProtocolType');
  });

  it('STILL surfaces an out-of-band ProtocolType away from the default — detection preserved', () => {
    const schema = parseSchema(GATEWAY_SCHEMA_JSON);
    const res = mk({ Name: 'my-gw' });
    const f = classifyResource(res, { Name: 'my-gw', ProtocolType: 'SOMETHING_ELSE' }, schema, {});
    expect(tier(f, 'undeclared')).toContain('ProtocolType');
    expect(tier(f, 'atDefault')).not.toContain('ProtocolType');
  });
});
