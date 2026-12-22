import { describe, expect, it } from 'vite-plus/test';
import { writeOnlyReincludeOps } from '../src/revert/plan.js';
import type { SchemaInfo } from '../src/types.js';

const lambdaSchema: SchemaInfo = {
  readOnly: new Set(),
  writeOnly: new Set(),
  createOnly: new Set(),
  readOnlyPaths: [],
  writeOnlyPaths: ['Code.S3Bucket', 'Code.S3Key', 'Code.ZipFile'],
  createOnlyPaths: [],
  defaults: {},
  defaultPaths: {},
};

describe('Lambda Code is never re-included into an unrelated CC revert patch', () => {
  const declared = { Code: { ZipFile: "exports.handler = async () => 'ok';" }, Handler: 'h' };
  it('a TracingConfig-only patch does NOT re-include Code.ZipFile (side-effectful write)', () => {
    const ops = writeOnlyReincludeOps(
      declared,
      lambdaSchema,
      [{ op: 'remove', path: '/TracingConfig', human: 'TracingConfig -> remove' }],
      'AWS::Lambda::Function'
    );
    expect(ops).toEqual([]);
  });
  it('without the type-specific skip, the same shape IS re-included (contract preserved for other types)', () => {
    const ops = writeOnlyReincludeOps(declared, lambdaSchema, [
      { op: 'remove', path: '/TracingConfig', human: 'TracingConfig -> remove' },
    ]);
    expect(ops).toMatchObject([{ op: 'add', path: '/Code/ZipFile' }]);
  });
});
