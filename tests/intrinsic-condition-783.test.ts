import { describe, expect, it } from 'vite-plus/test';
import { resolve } from '../src/normalize/intrinsic-resolver.js';
import type { ResolverContext } from '../src/types.js';

function ctx(over: Partial<ResolverContext> = {}): ResolverContext {
  return {
    params: { Env: 'prod' },
    pseudo: {
      'AWS::Region': 'us-east-1',
      'AWS::AccountId': '123',
      'AWS::Partition': 'aws',
      'AWS::URLSuffix': 'amazonaws.com',
      'AWS::StackName': 'S',
      'AWS::StackId': 'id',
    },
    conditions: {},
    physIds: {},
    liveAttrs: {},
    mappings: {},
    exports: {},
    condCache: new Map(),
    ...over,
  };
}

describe('intrinsic resolver: {Condition: name} in property position is literal (#783)', () => {
  it('passes a single-key {Condition: <known name>} through UNCHANGED in property position', () => {
    const c = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } } });
    expect(resolve({ Foo: { Condition: 'IsProd' } }, c)).toEqual({ Foo: { Condition: 'IsProd' } });
  });

  it('keeps a single-key {Condition: <unknown name>} literal, not UNRESOLVED', () => {
    const c = ctx();
    expect(resolve({ Bar: { Condition: 'Nope' } }, c)).toEqual({ Bar: { Condition: 'Nope' } });
  });

  it('leaves a bare top-level {Condition: name} literal in a property bag', () => {
    const c = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } } });
    expect(resolve({ Condition: 'IsProd' }, c)).toEqual({ Condition: 'IsProd' });
  });

  it('still resolves nested intrinsics that SHARE the object with a literal Condition key', () => {
    const c = ctx();
    expect(resolve({ Condition: 'IsProd', Region: { Ref: 'AWS::Region' } }, c)).toEqual({
      Condition: 'IsProd',
      Region: 'us-east-1',
    });
  });

  it('REGRESSION: Fn::If still evaluates its named condition correctly', () => {
    const c = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } } });
    expect(resolve({ 'Fn::If': ['IsProd', 'yes', 'no'] }, c)).toBe('yes');
    const cNo = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'dev'] } } });
    expect(resolve({ 'Fn::If': ['IsProd', 'yes', 'no'] }, cNo)).toBe('no');
  });

  it('REGRESSION: {Condition: name} as an Fn::And/Or/Not OPERAND is still honored', () => {
    const c = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } } });
    expect(resolve({ 'Fn::And': [{ Condition: 'IsProd' }, true] }, c)).toBe(true);
    expect(resolve({ 'Fn::Not': [{ Condition: 'IsProd' }] }, c)).toBe(false);
    const chained = ctx({
      conditions: {
        Base: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] },
        Derived: { 'Fn::And': [{ Condition: 'Base' }, true] },
      },
    });
    expect(resolve({ 'Fn::If': ['Derived', 'then', 'else'] }, chained)).toBe('then');
  });
});
