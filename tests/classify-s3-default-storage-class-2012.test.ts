// #2012 — AWS added `DefaultStorageClass` to the AWS::S3::Bucket registry schema; Cloud Control
// returns STANDARD on every bucket that never set it, so a clean deploy surfaced it as drift.
import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { Finding, SchemaInfo } from '../src/types.js';

const tier = (fs: Finding[], t: string) =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();

const schema: SchemaInfo = {
  readOnly: new Set(['Arn']),
  writeOnly: new Set(),
  createOnly: new Set(['BucketName']),
  readOnlyPaths: ['Arn'],
  writeOnlyPaths: [],
  createOnlyPaths: ['BucketName'],
  defaults: {},
  defaultPaths: {},
};

const bucket = (live: Record<string, unknown>) =>
  classifyResource(
    {
      logicalId: 'Bucket',
      resourceType: 'AWS::S3::Bucket',
      physicalId: 'cdkrd-2012-bucket',
      declared: {},
    },
    { BucketName: 'cdkrd-2012-bucket', ...live },
    schema
  );

describe('#2012 AWS::S3::Bucket DefaultStorageClass', () => {
  it('an undeclared STANDARD folds atDefault', () => {
    const findings = bucket({ DefaultStorageClass: 'STANDARD' });
    expect(tier(findings, 'undeclared')).toEqual([]);
    expect(tier(findings, 'atDefault')).toContain('DefaultStorageClass');
  });

  it('an out-of-band switch to INTELLIGENT_TIERING surfaces', () => {
    expect(tier(bucket({ DefaultStorageClass: 'INTELLIGENT_TIERING' }), 'undeclared')).toEqual([
      'DefaultStorageClass',
    ]);
  });
});
