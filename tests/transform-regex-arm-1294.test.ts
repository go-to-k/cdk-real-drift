import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const baseSchema: Omit<SchemaInfo, 'propertyTransforms'> = {
  readOnly: new Set(),
  writeOnly: new Set(),
  createOnly: new Set(),
  readOnlyPaths: [],
  writeOnlyPaths: [],
  createOnlyPaths: [],
  defaults: {},
  defaultPaths: {},
};
const schema = (propertyTransforms: Record<string, string>): SchemaInfo => ({
  ...baseSchema,
  propertyTransforms,
});
const declaredPaths = (fs: Finding[]): string[] =>
  fs
    .filter((f) => f.tier === 'declared')
    .map((f) => f.path)
    .sort();
const mk = (resourceType: string, declared: Record<string, unknown>): DesiredResource => ({
  logicalId: 'R',
  resourceType,
  physicalId: 'phys',
  declared,
});

describe('#1294 pattern-producing propertyTransform matches live against the transformed regex', () => {
  it('ECS Service TaskDefinition — transform builds an ARN PATTERN from the declared family:rev', () => {
    const res = mk('AWS::ECS::Service', { TaskDefinition: 'webtask:3' });
    const s = schema({
      TaskDefinition: '"arn:aws:ecs:[^:]*:[0-9]*:task-definition/" & TaskDefinition',
    });
    const f = classifyResource(
      res,
      { TaskDefinition: 'arn:aws:ecs:us-east-1:123456789012:task-definition/webtask:3' },
      s
    );
    expect(declaredPaths(f)).not.toContain('TaskDefinition');
  });

  it('DirectConnect Connection Location — a CONSTANT pattern matches an arbitrary conforming live', () => {
    const res = mk('AWS::DirectConnect::Connection', { Location: 'my-conn' });
    const s = schema({ Location: '"^[a-zA-Z0-9-]+$"' });
    const f = classifyResource(res, { Location: 'abc-123' }, s);
    expect(declaredPaths(f)).not.toContain('Location');
  });

  it('NEGATIVE: a live value that FAILS the constant pattern still surfaces as declared drift', () => {
    const res = mk('AWS::DirectConnect::Connection', { Location: 'my-conn' });
    const s = schema({ Location: '"^[a-zA-Z0-9-]+$"' });
    const f = classifyResource(res, { Location: 'has space!' }, s);
    expect(declaredPaths(f)).toContain('Location');
  });

  it('GUARD: a value-producing transform whose output == declared is NOT reinterpreted as a pattern', () => {
    const res = mk('AWS::DirectConnect::Connection', { Location: 'abc' });
    const s = schema({ Location: 'Location' });
    const f = classifyResource(res, { Location: 'abcd' }, s);
    expect(declaredPaths(f)).toContain('Location');
  });

  it('CONTROL: with NO propertyTransform, the ECS ARN divergence surfaces as declared drift', () => {
    const res = mk('AWS::ECS::Service', { TaskDefinition: 'webtask:3' });
    const f = classifyResource(
      res,
      { TaskDefinition: 'arn:aws:ecs:us-east-1:123456789012:task-definition/webtask:3' },
      baseSchema
    );
    expect(declaredPaths(f)).toContain('TaskDefinition');
  });
});
