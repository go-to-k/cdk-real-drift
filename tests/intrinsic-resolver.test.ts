import { describe, expect, it } from 'vite-plus/test';
import {
  containsDynamicReference,
  hasUnresolved,
  isDynamicReference,
  NOVALUE,
  resolve,
  resolveProperties,
  UNRESOLVED,
} from '../src/normalize/intrinsic-resolver.js';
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
    physIds: { MyBucket: 'bucket-phys' },
    liveAttrs: {},
    mappings: {},
    exports: {},
    condCache: new Map(),
    ...over,
  };
}

describe('intrinsic resolver', () => {
  it('resolves Ref to params / pseudo / physical id, UNRESOLVED otherwise', () => {
    expect(resolve({ Ref: 'Env' }, ctx())).toBe('prod');
    expect(resolve({ Ref: 'AWS::Region' }, ctx())).toBe('us-east-1');
    expect(resolve({ Ref: 'MyBucket' }, ctx())).toBe('bucket-phys');
    expect(resolve({ Ref: 'Nope' }, ctx())).toBe(UNRESOLVED);
  });

  it('resolves Fn::Sub with pseudo + vars; GetAtt-form unresolved without live attrs', () => {
    expect(resolve({ 'Fn::Sub': 'a-${Env}-${AWS::Region}' }, ctx())).toBe('a-prod-us-east-1');
    expect(resolve({ 'Fn::Sub': '${Thing.Arn}' }, ctx())).toBe(UNRESOLVED);
  });

  it('resolves Fn::Sub GetAtt-form against live attributes', () => {
    const c = ctx({ liveAttrs: { Thing: { Arn: 'arn:aws:x:::thing' } } });
    expect(resolve({ 'Fn::Sub': 'v=${Thing.Arn}' }, c)).toBe('v=arn:aws:x:::thing');
  });

  it('resolves Fn::Base64 of a literal string', () => {
    expect(resolve({ 'Fn::Base64': 'hello' }, ctx())).toBe('aGVsbG8=');
  });

  it('resolves Fn::Base64 of a nested Fn::Sub (the EC2 UserData shape)', () => {
    expect(resolve({ 'Fn::Base64': { 'Fn::Sub': 'echo ${Env}' } }, ctx())).toBe('ZWNobyBwcm9k');
  });

  it('Fn::Base64 fails closed (UNRESOLVED) when its inner is unresolved or not a string', () => {
    expect(resolve({ 'Fn::Base64': { 'Fn::GetAtt': ['X', 'Arn'] } }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Base64': { foo: 'bar' } }, ctx())).toBe(UNRESOLVED);
  });

  it('evaluates Fn::If via conditions', () => {
    const c = ctx({ conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } } });
    expect(resolve({ 'Fn::If': ['IsProd', 'yes', 'no'] }, c)).toBe('yes');
  });

  it('Fn::Equals coerces a stringified Number/Boolean param to a numeric/boolean literal', () => {
    const cNum = ctx({
      params: { Env: 'prod', MaxAZs: '2' },
      conditions: { HasTwo: { 'Fn::Equals': [{ Ref: 'MaxAZs' }, 2] } },
    });
    expect(resolve({ 'Fn::If': ['HasTwo', 2, 1] }, cNum)).toBe(2);
    expect(resolve({ 'Fn::Equals': [{ Ref: 'MaxAZs' }, 2] }, cNum)).toBe(true);

    const cBool = ctx({
      params: { Env: 'prod', Enabled: 'true' },
      conditions: { On: { 'Fn::Equals': [{ Ref: 'Enabled' }, true] } },
    });
    expect(resolve({ 'Fn::If': ['On', 'on', 'off'] }, cBool)).toBe('on');

    const cNo = ctx({ params: { N: '2' }, conditions: { C: { 'Fn::Equals': [{ Ref: 'N' }, 3] } } });
    expect(resolve({ 'Fn::If': ['C', 'yes', 'no'] }, cNo)).toBe('no');
    expect(resolve({ 'Fn::Equals': ['2.0', 2] }, ctx())).toBe(false);
  });

  it('Fn::GetAtt is UNRESOLVED without live attrs; Fn::Join drops NoValue', () => {
    expect(resolve({ 'Fn::GetAtt': ['X', 'Arn'] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': ['-', ['a', { Ref: 'AWS::NoValue' }, 'b']] }, ctx())).toBe('a-b');
  });

  it('Fn::Join fails closed when a list element is a non-scalar carrying deep UNRESOLVED', () => {
    expect(
      resolve({ 'Fn::Join': ['', ['p-', { wrap: { 'Fn::GetAtt': ['X', 'Y'] } }, '-s']] }, ctx())
    ).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': ['', ['a', [{ 'Fn::GetAtt': ['X', 'Y'] }], 'b']] }, ctx())).toBe(
      UNRESOLVED
    );
    expect(resolve({ 'Fn::Join': ['-', ['a', 'b', 'c']] }, ctx())).toBe('a-b-c');
  });

  it('Fn::Sub fails closed when a variable resolves to a non-scalar', () => {
    expect(resolve({ 'Fn::Sub': ['x-${V}', { V: { Ref: 'AWS::NoValue' } }] }, ctx())).toBe(
      UNRESOLVED
    );
    expect(
      resolve({ 'Fn::Sub': ['x-${V}', { V: { wrap: { 'Fn::GetAtt': ['X', 'Y'] } } }] }, ctx())
    ).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': ['x-${V}', { V: 'ok' }] }, ctx())).toBe('x-ok');
  });

  it('Fn::Sub GetAtt/Ref branches fail closed on a non-scalar resolution', () => {
    const c = ctx({
      params: { Env: 'prod', SubnetList: ['subnet-a', 'subnet-b'] },
      liveAttrs: { DB: { Endpoint: { Address: 'db.host', Port: 5432 }, Address: 'db.host' } },
    });
    expect(resolve({ 'Fn::Sub': 'e=${DB.Endpoint}' }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': 'sn-${SubnetList}' }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': 'env-${Env}' }, c)).toBe('env-prod');
    expect(resolve({ 'Fn::Sub': 'h=${DB.Address}' }, c)).toBe('h=db.host');
  });

  it('Fn::GetAtt resolves against live attributes (incl. dotted path), else UNRESOLVED', () => {
    const c = ctx({
      liveAttrs: { Role: { Arn: 'arn:aws:iam::123:role/r' }, Db: { Endpoint: { Address: 'h' } } },
    });
    expect(resolve({ 'Fn::GetAtt': ['Role', 'Arn'] }, c)).toBe('arn:aws:iam::123:role/r');
    expect(resolve({ 'Fn::GetAtt': ['Db', 'Endpoint.Address'] }, c)).toBe('h');
    expect(resolve({ 'Fn::GetAtt': ['Role', 'Missing'] }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::GetAtt': ['Ghost', 'Arn'] }, c)).toBe(UNRESOLVED);
  });

  it('Fn::GetAtt of a declared-property-mirroring attr resolves to the DECLARED value, not live', () => {
    const c = ctx({
      typeOf: { IdPool: 'AWS::Cognito::IdentityPool' },
      declaredRawProps: { IdPool: { IdentityPoolName: 'my-pool' } },
      liveAttrs: { IdPool: { Id: 'us-east-1:abc', Name: 'my-pool-RENAMED' } },
    });
    expect(resolve({ 'Fn::GetAtt': ['IdPool', 'Name'] }, c)).toBe('my-pool');
    expect(
      resolve(
        {
          'Fn::Join': [
            '',
            ['Default Authenticated Role for Identity Pool ', { 'Fn::GetAtt': ['IdPool', 'Name'] }],
          ],
        },
        c
      )
    ).toBe('Default Authenticated Role for Identity Pool my-pool');
    expect(resolve({ 'Fn::GetAtt': ['IdPool', 'Id'] }, c)).toBe('us-east-1:abc');
  });

  it('Fn::GetAtt of a mirroring attr falls back to LIVE when the declared property is absent', () => {
    const c = ctx({
      typeOf: { IdPool: 'AWS::Cognito::IdentityPool' },
      declaredRawProps: { IdPool: {} },
      liveAttrs: { IdPool: { Name: 'auto-generated' } },
    });
    expect(resolve({ 'Fn::GetAtt': ['IdPool', 'Name'] }, c)).toBe('auto-generated');
  });

  it('Fn::GetAtt Outputs.<key> resolves against a nested Stacks OutputKey/OutputValue array', () => {
    const c = ctx({
      typeOf: { Nested: 'AWS::CloudFormation::Stack' },
      liveAttrs: {
        Nested: {
          Outputs: [
            { OutputKey: 'BucketArn', OutputValue: 'arn:aws:s3:::my-nested-bucket' },
            { OutputKey: 'QueueUrl', OutputValue: 'https://sqs/q' },
          ],
        },
      },
    });
    expect(resolve({ 'Fn::GetAtt': ['Nested', 'Outputs.BucketArn'] }, c)).toBe(
      'arn:aws:s3:::my-nested-bucket'
    );
    expect(resolve({ 'Fn::GetAtt': ['Nested', 'Outputs.QueueUrl'] }, c)).toBe('https://sqs/q');
    expect(resolve({ 'Fn::Sub': 'b=${Nested.Outputs.BucketArn}' }, c)).toBe(
      'b=arn:aws:s3:::my-nested-bucket'
    );
    expect(resolve({ 'Fn::GetAtt': ['Nested', 'Outputs.Nope'] }, c)).toBe(UNRESOLVED);
  });

  it('Outputs-array lookup is confined to AWS::CloudFormation::Stack', () => {
    const c = ctx({
      typeOf: { Other: 'AWS::Some::Other' },
      liveAttrs: {
        Other: { Outputs: [{ OutputKey: 'BucketArn', OutputValue: 'arn:aws:s3:::x' }] },
      },
    });
    expect(resolve({ 'Fn::GetAtt': ['Other', 'Outputs.BucketArn'] }, c)).toBe(UNRESOLVED);
  });

  it('resolveProperties prunes NoValue keys', () => {
    const out = resolveProperties({ A: 'x', B: { Ref: 'AWS::NoValue' } }, ctx());
    expect(out).toEqual({ A: 'x' });
  });

  it('FAIL-CLOSED: Fn::If with an unresolvable condition → UNRESOLVED (no guessed branch)', () => {
    const c = ctx({ conditions: { C: { 'Fn::Equals': [{ Ref: 'Unknown' }, 'x'] } } });
    expect(resolve({ 'Fn::If': ['C', 'then', 'else'] }, c)).toBe(UNRESOLVED);
  });

  it('FAIL-CLOSED: a self-referential / cyclic condition → UNRESOLVED without hanging', () => {
    const selfRef = ctx({ conditions: { A: { 'Fn::And': [{ Condition: 'A' }, true] } } });
    expect(resolve({ 'Fn::If': ['A', 'then', 'else'] }, selfRef)).toBe(UNRESOLVED);

    const mutual = ctx({
      conditions: {
        A: { 'Fn::And': [{ Condition: 'B' }, true] },
        B: { 'Fn::And': [{ Condition: 'A' }, true] },
      },
    });
    expect(resolve({ 'Fn::If': ['A', 'then', 'else'] }, mutual)).toBe(UNRESOLVED);
  });

  it('FAIL-CLOSED: Fn::Equals / And / Or / Not with an unresolved operand → UNRESOLVED', () => {
    expect(resolve({ 'Fn::Equals': [{ Ref: 'Unknown' }, 'x'] }, ctx())).toBe(UNRESOLVED);
    const c = ctx({ conditions: { U: { 'Fn::Equals': [{ Ref: 'Unknown' }, 'x'] } } });
    expect(resolve({ 'Fn::And': [{ Condition: 'U' }, true] }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Not': [{ Condition: 'U' }] }, c)).toBe(UNRESOLVED);
  });

  it('CommaDelimitedList param resolves to an array (Fn::Join + HasX condition work)', () => {
    const empty = ctx({ params: { List: [] } });
    expect(resolve({ 'Fn::Join': ['', { Ref: 'List' }] }, empty)).toBe('');
    const c = ctx({
      params: { List: [] },
      conditions: {
        HasList: { 'Fn::Not': [{ 'Fn::Equals': [{ 'Fn::Join': ['', { Ref: 'List' }] }, ''] }] },
      },
    });
    expect(resolve({ 'Fn::If': ['HasList', 'yes', 'no'] }, c)).toBe('no');
    const c2 = ctx({
      params: { List: ['a', 'b'] },
      conditions: {
        HasList: { 'Fn::Not': [{ 'Fn::Equals': [{ 'Fn::Join': ['', { Ref: 'List' }] }, ''] }] },
      },
    });
    expect(resolve({ 'Fn::If': ['HasList', 'yes', 'no'] }, c2)).toBe('yes');
  });

  it('Fn::FindInMap resolves an existing path, else UNRESOLVED (incl. unresolvable key)', () => {
    const c = ctx({ mappings: { RegionMap: { 'us-east-1': { ami: 'ami-123' } } } });
    expect(resolve({ 'Fn::FindInMap': ['RegionMap', { Ref: 'AWS::Region' }, 'ami'] }, c)).toBe(
      'ami-123'
    );
    expect(resolve({ 'Fn::FindInMap': ['RegionMap', 'us-east-1', 'nope'] }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::FindInMap': ['RegionMap', { Ref: 'Ghost' }, 'ami'] }, c)).toBe(
      UNRESOLVED
    );
  });

  it('Fn::FindInMap honors the optional 4th DefaultValue when the path is absent', () => {
    const c = ctx({ mappings: { RegionMap: { 'us-east-1': { ami: 'ami-123' } } } });
    expect(
      resolve({ 'Fn::FindInMap': ['RegionMap', 'us-east-1', 'nope', { DefaultValue: 'fb' }] }, c)
    ).toBe('fb');
    expect(
      resolve({ 'Fn::FindInMap': ['RegionMap', 'us-east-1', 'ami', { DefaultValue: 'fb' }] }, c)
    ).toBe('ami-123');
    expect(
      resolve({ 'Fn::FindInMap': ['Ghost', 'x', 'y', { DefaultValue: { Ref: 'Env' } }] }, c)
    ).toBe('prod');
    expect(
      resolve({ 'Fn::FindInMap': ['Ghost', 'x', 'y', { DefaultValue: { Ref: 'Nope' } }] }, c)
    ).toBe(UNRESOLVED);
  });

  it('Fn::FindInMap stringifies a numeric-/boolean-literal key argument (#1075)', () => {
    const c = ctx({
      mappings: {
        AcctMap: { '123456789012': { Bucket: 'my-bucket' } },
        FlagMap: { true: { Port: '443' } },
        RegionMap: { 'us-east-1': { '80': 'http' } },
      },
    });
    expect(resolve({ 'Fn::FindInMap': ['AcctMap', 123456789012, 'Bucket'] }, c)).toBe('my-bucket');
    expect(resolve({ 'Fn::FindInMap': ['FlagMap', true, 'Port'] }, c)).toBe('443');
    expect(resolve({ 'Fn::FindInMap': ['RegionMap', 'us-east-1', 80] }, c)).toBe('http');
    expect(resolve({ 'Fn::FindInMap': ['AcctMap', { Ref: 'Ghost' }, 'Bucket'] }, c)).toBe(
      UNRESOLVED
    );
  });

  it('Fn::Split splits a resolved string, propagates UNRESOLVED', () => {
    expect(resolve({ 'Fn::Split': [',', 'a,b,c'] }, ctx())).toEqual(['a', 'b', 'c']);
    expect(resolve({ 'Fn::Split': [',', { Ref: 'Env' }] }, ctx())).toEqual(['prod']);
    expect(resolve({ 'Fn::Split': [',', { Ref: 'Ghost' }] }, ctx())).toBe(UNRESOLVED);
  });

  it('Fn::ImportValue resolves a prefetched export, else UNRESOLVED', () => {
    const c = ctx({ exports: { SharedArn: 'arn:aws:x:::shared' } });
    expect(resolve({ 'Fn::ImportValue': 'SharedArn' }, c)).toBe('arn:aws:x:::shared');
    expect(resolve({ 'Fn::ImportValue': 'Missing' }, c)).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::ImportValue': { Ref: 'Ghost' } }, c)).toBe(UNRESOLVED);
  });

  it('Fn::Sub treats ${!Literal} as a literal ${Literal} (no resolution)', () => {
    expect(resolve({ 'Fn::Sub': 'a-${!Literal}-${Env}' }, ctx())).toBe('a-${Literal}-prod');
  });

  it('FAIL-CLOSED: Fn::Select out-of-range index / unresolved element → UNRESOLVED', () => {
    expect(resolve({ 'Fn::Select': [1, ['a', 'b']] }, ctx())).toBe('b');
    expect(resolve({ 'Fn::Select': [5, ['a', 'b']] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Select': [0, [{ Ref: 'Ghost' }, 'b']] }, ctx())).toBe(UNRESOLVED);
  });

  it('Fn::Select resolves an intrinsic index (CFn allows Ref/FindInMap as the index)', () => {
    const c = ctx({ params: { Env: 'prod', Idx: '1' } });
    expect(resolve({ 'Fn::Select': [{ Ref: 'Idx' }, ['a', 'b', 'c']] }, c)).toBe('b');
    expect(resolve({ 'Fn::Select': ['2', ['a', 'b', 'c']] }, c)).toBe('c');
    expect(resolve({ 'Fn::Select': [{ Ref: 'Ghost' }, ['a', 'b']] }, c)).toBe(UNRESOLVED);
  });

  it('hasUnresolved detects sentinel at depth', () => {
    expect(hasUnresolved({ a: { b: [UNRESOLVED] } })).toBe(true);
    expect(hasUnresolved({ a: 1 })).toBe(false);
    expect(NOVALUE).toBeTypeOf('symbol');
  });

  it('R130: dynamic reference {{resolve:…}} → UNRESOLVED', () => {
    const secret =
      '{{resolve:secretsmanager:arn:aws:secretsmanager:us-east-1:111111111111:secret:Db-abc:SecretString:username::}}';
    expect(resolve(secret, ctx())).toBe(UNRESOLVED);
    expect(resolve('{{resolve:ssm:/my/param:1}}', ctx())).toBe(UNRESOLVED);
    expect(resolve('{{resolve:ssm-secure:/my/secure:5}}', ctx())).toBe(UNRESOLVED);
    const props = resolveProperties({ MasterUsername: secret, Engine: 'mysql' }, ctx());
    expect(props.MasterUsername).toBe(UNRESOLVED);
    expect(props.Engine).toBe('mysql');
  });

  it('R130: an Fn::Join that ASSEMBLES a dynamic reference resolves to UNRESOLVED', () => {
    const join = {
      'Fn::Join': [
        '',
        ['{{resolve:secretsmanager:', { Ref: 'MyBucket' }, ':SecretString:username::}}'],
      ],
    };
    expect(resolve(join, ctx())).toBe(UNRESOLVED);
    expect(
      resolve(
        { 'Fn::Sub': '{{resolve:secretsmanager:${MyBucket}:SecretString:username::}}' },
        ctx()
      )
    ).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': ['-', ['a', { Ref: 'Env' }]] }, ctx())).toBe('a-prod');
  });

  it('R130 #1073: a dynamic reference resolved via Ref/FindInMap/Select/ImportValue → UNRESOLVED', () => {
    const secret =
      '{{resolve:secretsmanager:arn:aws:secretsmanager:us-east-1:111111111111:secret:Db-abc:SecretString:username::}}';
    const ssm = '{{resolve:ssm-secure:/my/secure:5}}';

    expect(resolve({ Ref: 'SecretRef' }, ctx({ params: { SecretRef: secret } }))).toBe(UNRESOLVED);

    const mapCtx = ctx({ mappings: { M: { top: { key: ssm } } } });
    expect(resolve({ 'Fn::FindInMap': ['M', 'top', 'key'] }, mapCtx)).toBe(UNRESOLVED);
    expect(
      resolve(
        { 'Fn::FindInMap': ['M', 'nope', 'nope', { DefaultValue: { Ref: 'SecretRef' } }] },
        ctx({ mappings: { M: {} }, params: { SecretRef: secret } })
      )
    ).toBe(UNRESOLVED);

    expect(resolve({ 'Fn::Select': [1, ['a', secret, 'c']] }, ctx())).toBe(UNRESOLVED);

    expect(
      resolve({ 'Fn::ImportValue': 'SecretExport' }, ctx({ exports: { SecretExport: ssm } }))
    ).toBe(UNRESOLVED);

    expect(resolve({ Ref: 'Env' }, ctx())).toBe('prod');
    expect(
      resolve(
        { 'Fn::FindInMap': ['M', 'top', 'key'] },
        ctx({ mappings: { M: { top: { key: 'plain' } } } })
      )
    ).toBe('plain');
    expect(resolve({ 'Fn::Select': [0, ['first', 'second']] }, ctx())).toBe('first');
    expect(
      resolve({ 'Fn::ImportValue': 'PlainExport' }, ctx({ exports: { PlainExport: 'plain-val' } }))
    ).toBe('plain-val');
  });

  it('#851: malformed Fn::Sub shapes → UNRESOLVED (no throw)', () => {
    expect(resolve({ 'Fn::Sub': 5 }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': null }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': {} }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': [] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': [5, {}] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Sub': ['x-${V}', { V: 'ok' }] }, ctx())).toBe('x-ok');
  });

  it('#851: non-string Fn::Join delimiter → UNRESOLVED (no fabricated value)', () => {
    expect(resolve({ 'Fn::Join': [{ Ref: 'AWS::Region' }, ['a', 'b']] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': [0, ['a', 'b']] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': [null, ['a', 'b']] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Join': ['-', ['a', 'b']] }, ctx())).toBe('a-b');
  });

  it('#852: Fn::GetAtt long-form STRING argument resolves against live attrs', () => {
    const c = ctx({
      liveAttrs: { Bucket: { Arn: 'arn:aws:s3:::b' }, Db: { Endpoint: { Address: 'h' } } },
    });
    expect(resolve({ 'Fn::GetAtt': 'Bucket.Arn' }, c)).toBe('arn:aws:s3:::b');
    expect(resolve({ 'Fn::GetAtt': 'Db.Endpoint.Address' }, c)).toBe('h');
    expect(resolve({ 'Fn::GetAtt': 'Bucket' }, c)).toBe(UNRESOLVED);
    const nested = ctx({
      typeOf: { Nested: 'AWS::CloudFormation::Stack' },
      liveAttrs: { Nested: { Outputs: [{ OutputKey: 'BucketArn', OutputValue: 'arn:x' }] } },
    });
    expect(resolve({ 'Fn::GetAtt': 'Nested.Outputs.BucketArn' }, nested)).toBe('arn:x');
  });

  it('#854: Fn::Cidr splits a block into the documented subnet array', () => {
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/16', 6, 8] }, ctx())).toEqual([
      '10.0.0.0/24',
      '10.0.1.0/24',
      '10.0.2.0/24',
      '10.0.3.0/24',
      '10.0.4.0/24',
      '10.0.5.0/24',
    ]);
    expect(resolve({ 'Fn::Cidr': ['192.168.0.0/24', 1, 4] }, ctx())).toEqual(['192.168.0.0/28']);
  });

  it('#854: Fn::Cidr nests inside Fn::Select (a subnet CidrBlock declaration)', () => {
    expect(resolve({ 'Fn::Select': [0, { 'Fn::Cidr': ['10.0.0.0/16', 6, 8] }] }, ctx())).toBe(
      '10.0.0.0/24'
    );
    expect(resolve({ 'Fn::Select': [3, { 'Fn::Cidr': ['10.0.0.0/16', 6, 8] }] }, ctx())).toBe(
      '10.0.3.0/24'
    );
  });

  it('#854: Fn::Cidr fails closed on out-of-range / malformed / IPv6 / unresolved args', () => {
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/16', 300, 8] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/24', 1, 16] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.999/16', 1, 8] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0', 1, 8] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['2001:db8::/32', 1, 64] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': [{ Ref: 'Ghost' }, 6, 8] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/16', 6] }, ctx())).toBe(UNRESOLVED);
  });

  it('#902: an UNRESOLVED count/cidrBits/ipBlock fails closed, never throws', () => {
    expect(() =>
      resolve({ 'Fn::Cidr': ['10.0.0.0/16', { 'Fn::GetAtt': ['X', 'Y'] }, 8] }, ctx())
    ).not.toThrow();
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/16', { 'Fn::GetAtt': ['X', 'Y'] }, 8] }, ctx())).toBe(
      UNRESOLVED
    );
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/16', 6, { 'Fn::GetAtt': ['X', 'Y'] }] }, ctx())).toBe(
      UNRESOLVED
    );
    expect(resolve({ 'Fn::Cidr': [{ 'Fn::GetAtt': ['X', 'Y'] }, 6, 8] }, ctx())).toBe(UNRESOLVED);
  });

  it('#902: a non-network-aligned ipBlock (host bits set) fails closed', () => {
    expect(resolve({ 'Fn::Cidr': ['10.0.0.128/24', 2, 4] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.128/24', 16, 4] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.3/24', 2, 4] }, ctx())).toBe(UNRESOLVED);
    expect(resolve({ 'Fn::Cidr': ['10.0.0.0/24', 2, 4] }, ctx())).toEqual([
      '10.0.0.0/28',
      '10.0.0.16/28',
    ]);
  });

  it('R130: isDynamicReference matches only real dynamic-reference tokens', () => {
    expect(isDynamicReference('{{resolve:secretsmanager:my-secret:SecretString:user::}}')).toBe(
      true
    );
    expect(isDynamicReference('{{resolve:ssm:/p:1}}')).toBe(true);
    expect(isDynamicReference('{{resolve:ssm-secure:/p:1}}')).toBe(true);
    expect(isDynamicReference('admin')).toBe(false);
    expect(isDynamicReference('{{resolve:other:x}}')).toBe(false);
    expect(isDynamicReference('prefix-{{resolve:ssm:/p:1}}')).toBe(false);
    expect(isDynamicReference('{{resolve:ssm:/p:1}}-suffix')).toBe(false);
    expect(isDynamicReference('')).toBe(false);
  });

  it('#722: containsDynamicReference matches an EMBEDDED well-formed token', () => {
    expect(containsDynamicReference('{{resolve:secretsmanager:s:SecretString:pw::}}')).toBe(true);
    expect(containsDynamicReference('{{resolve:ssm:/p:1}}')).toBe(true);
    expect(containsDynamicReference('{{resolve:ssm-secure:/p:1}}')).toBe(true);
    expect(
      containsDynamicReference(
        'postgres://admin:{{resolve:secretsmanager:MySecret:SecretString:password}}@host:5432/db'
      )
    ).toBe(true);
    expect(containsDynamicReference('prefix-{{resolve:ssm:/p:1}}')).toBe(true);
    expect(containsDynamicReference('{{resolve:ssm:/p:1}}-suffix')).toBe(true);
    expect(containsDynamicReference('admin')).toBe(false);
    expect(containsDynamicReference('see {{resolve later}}')).toBe(false);
    expect(containsDynamicReference('{{resolve:unknownsvc:x}}')).toBe(false);
    expect(containsDynamicReference('a bare {{resolve fragment')).toBe(false);
    expect(containsDynamicReference('')).toBe(false);
  });

  it('#722: an EMBEDDED dynamic reference in a larger literal string → UNRESOLVED', () => {
    expect(
      resolve(
        'postgres://admin:{{resolve:secretsmanager:MySecret:SecretString:password}}@host:5432/db',
        ctx()
      )
    ).toBe(UNRESOLVED);
    expect(resolve('{{resolve:secretsmanager:MySecret:SecretString:password}}', ctx())).toBe(
      UNRESOLVED
    );
    expect(
      resolve(
        { ConnStr: 'redis://{{resolve:ssm-secure:/db/pw:1}}@r.example.com', Port: 6379 },
        ctx()
      )
    ).toEqual({ ConnStr: UNRESOLVED, Port: 6379 });
  });

  it('#722: a dynamic reference EMBEDDED via Fn::Join → UNRESOLVED', () => {
    expect(
      resolve(
        {
          'Fn::Join': [
            '',
            [
              'postgres://admin:',
              '{{resolve:secretsmanager:MySecret:SecretString:password}}',
              '@host:5432/db',
            ],
          ],
        },
        ctx()
      )
    ).toBe(UNRESOLVED);
  });

  it('#722: a dynamic reference EMBEDDED via Fn::Sub → UNRESOLVED', () => {
    expect(
      resolve(
        {
          'Fn::Sub': [
            'postgres://admin:{{resolve:secretsmanager:MySecret:SecretString:password}}@${Host}/db',
            { Host: 'db.example.com' },
          ],
        },
        ctx()
      )
    ).toBe(UNRESOLVED);
  });

  it('#1329: Fn::Select indexes the COMPACTED list (AWS::NoValue elements removed first)', () => {
    const c = ctx({
      params: { Env: 'dev' },
      conditions: { IsProd: { 'Fn::Equals': [{ Ref: 'Env' }, 'prod'] } },
    });
    expect(
      resolve(
        {
          'Fn::Select': [
            1,
            [{ 'Fn::If': ['IsProd', 'prod-only', { Ref: 'AWS::NoValue' }] }, 'b', 'c'],
          ],
        },
        c
      )
    ).toBe('c');
    expect(
      resolveProperties(
        {
          Port: {
            'Fn::Select': [0, [{ 'Fn::If': ['IsProd', 'x', { Ref: 'AWS::NoValue' }] }, 'y']],
          },
        },
        c
      )
    ).toEqual({ Port: 'y' });
    expect(resolve({ 'Fn::Select': [1, [{ Ref: 'AWS::NoValue' }, 'only']] }, ctx())).toBe(
      UNRESOLVED
    );
    expect(resolve({ 'Fn::Select': [1, ['a', 'b']] }, ctx())).toBe('b');
  });

  it('#1331: a dynamic-ref ELEMENT inside a produced list → whole value UNRESOLVED', () => {
    const ssm = '{{resolve:ssm:/prod/extra-sg}}';
    expect(resolve({ Ref: 'SgList' }, ctx({ params: { SgList: ['sg-aaa', ssm] } }))).toBe(
      UNRESOLVED
    );
    expect(
      resolve(
        { 'Fn::FindInMap': ['M', 'top', 'key'] },
        ctx({ mappings: { M: { top: { key: ['sg-aaa', ssm] } } } })
      )
    ).toBe(UNRESOLVED);
    expect(
      resolve(
        { 'Fn::FindInMap': ['M', 'top', 'key'] },
        ctx({ mappings: { M: { top: { key: ssm } } } })
      )
    ).toBe(UNRESOLVED);
    expect(resolve({ Ref: 'Secret' }, ctx({ params: { Secret: ssm } }))).toBe(UNRESOLVED);
    expect(resolve({ Ref: 'SgList' }, ctx({ params: { SgList: ['sg-aaa', 'sg-bbb'] } }))).toEqual([
      'sg-aaa',
      'sg-bbb',
    ]);
    expect(
      resolve(
        { 'Fn::FindInMap': ['M', 'top', 'key'] },
        ctx({ mappings: { M: { top: { key: ['a', 'b'] } } } })
      )
    ).toEqual(['a', 'b']);
  });

  it('#722 NEGATIVE: a literal that merely contains `{{resolve` without a valid token is NOT muted', () => {
    expect(resolve('see {{resolve later}}', ctx())).toBe('see {{resolve later}}');
    expect(resolve('{{resolve:unknownsvc:x}}', ctx())).toBe('{{resolve:unknownsvc:x}}');
    expect(resolve('just-a-plain-value', ctx())).toBe('just-a-plain-value');
  });

  it('#904 single-key `{Fn::Transform}` resolves UNRESOLVED (via the Fn:: default)', () => {
    expect(resolve({ 'Fn::Transform': { Name: 'AWS::Include', Parameters: {} } }, ctx())).toBe(
      UNRESOLVED
    );
  });

  it('#904 SIBLING-keyed `Fn::Transform` (the API GW Body + AWS::Include pattern) → UNRESOLVED, not a leaked literal', () => {
    const body = {
      swagger: '2.0',
      'Fn::Transform': { Name: 'AWS::Include', Parameters: { Location: 's3://b/paths.yaml' } },
    };
    expect(resolve(body, ctx())).toBe(UNRESOLVED);
    expect(resolve({ Body: body }, ctx())).toEqual({ Body: UNRESOLVED });
  });

  it('#904 NEGATIVE: an ordinary sibling-keyed object with NO Fn::Transform is walked normally', () => {
    expect(resolve({ swagger: '2.0', info: { title: 't' } }, ctx())).toEqual({
      swagger: '2.0',
      info: { title: 't' },
    });
  });
});
