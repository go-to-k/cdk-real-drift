import { describe, expect, it } from 'vite-plus/test';
import { detectTemplateFormat, parseCfnTemplate } from '../src/desired/yaml-cfn.js';

describe('yaml-cfn parse', () => {
  it('detects format by first non-space char', () => {
    expect(detectTemplateFormat('{"a":1}')).toBe('json');
    expect(detectTemplateFormat('Resources:\n  X: {}')).toBe('yaml');
  });

  it('parses JSON templates', () => {
    expect(parseCfnTemplate('{"Resources":{"B":{"Type":"AWS::S3::Bucket"}}}')).toEqual({
      Resources: { B: { Type: 'AWS::S3::Bucket' } },
    });
  });

  it('parses YAML with shorthand intrinsics into long-form', () => {
    const t = parseCfnTemplate(`Resources:
  B:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: !Ref MyParam
      Other: !Sub "x-\${AWS::Region}"
      Att: !GetAtt Foo.Arn
      Cond: !If [C, a, b]`);
    const p = (t as any).Resources.B.Properties;
    expect(p.BucketName).toEqual({ Ref: 'MyParam' });
    expect(p.Other).toEqual({ 'Fn::Sub': 'x-${AWS::Region}' });
    expect(p.Att).toEqual({ 'Fn::GetAtt': ['Foo', 'Arn'] });
    expect(p.Cond).toEqual({ 'Fn::If': ['C', 'a', 'b'] });
  });

  it('resolves multi-letter YAML 1.1 booleans, matching CloudFormation (#785)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      YesVal: yes
      NoVal: no
      OnVal: on
      OffVal: off`);
    const p = (t as any).Resources.R.Properties;
    expect(p.YesVal).toBe(true);
    expect(p.NoVal).toBe(false);
    expect(p.OnVal).toBe(true);
    expect(p.OffVal).toBe(false);
  });

  it('keeps a quoted leading-zero account id a string (no revert corruption, #785)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      Account: "012345678901"`);
    const p = (t as any).Resources.R.Properties;
    expect(p.Account).toBe('012345678901');
    expect(typeof p.Account).toBe('string');
  });

  it('keeps an unquoted date-like plain scalar a string, not a Date (#850)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      ExpirationDate: 2026-01-01
      Ver: 2010-09-09
      Ts: 2001-12-14 21:59:43.10 -5`);
    const p = (t as any).Resources.R.Properties;
    expect(p.ExpirationDate).toBe('2026-01-01');
    expect(p.ExpirationDate instanceof Date).toBe(false);
    expect(p.Ver).toBe('2010-09-09');
    expect(p.Ver instanceof Date).toBe(false);
    expect(p.Ts).toBe('2001-12-14 21:59:43.10 -5');
    expect(p.Ts instanceof Date).toBe(false);
  });

  it('keeps an EXPLICIT !!timestamp scalar a string, not a Date (#909)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      ExpirationDate: !!timestamp 2026-01-01
      Ver: !!timestamp 2010-09-09
      Ts: !!timestamp 2001-12-14T21:59:43.10-05:00`);
    const p = (t as any).Resources.R.Properties;
    expect(p.ExpirationDate).toBe('2026-01-01');
    expect(p.ExpirationDate instanceof Date).toBe(false);
    expect(p.Ver).toBe('2010-09-09');
    expect(p.Ver instanceof Date).toBe(false);
    expect(p.Ts).toBe('2001-12-14T21:59:43.10-05:00');
    expect(p.Ts instanceof Date).toBe(false);
  });

  it('keeps a single-letter Y/N plain scalar a string, not a boolean (#850)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::DynamoDB::Table
    Properties:
      AttrN: N
      AttrY: Y
      AttrLowerN: n
      AttrLowerY: y`);
    const p = (t as any).Resources.R.Properties;
    expect(p.AttrN).toBe('N');
    expect(p.AttrY).toBe('Y');
    expect(p.AttrLowerN).toBe('n');
    expect(p.AttrLowerY).toBe('y');
  });

  it('still resolves multi-letter booleans and plain numbers under the restricted 1.1 schema (#785 preserved)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      YesVal: yes
      NoVal: no
      OnVal: on
      OffVal: off
      TrueVal: true
      FalseVal: false
      Int: 12345
      NegInt: -7
      Float: -3.5
      Sci: 5e3`);
    const p = (t as any).Resources.R.Properties;
    expect(p.YesVal).toBe(true);
    expect(p.NoVal).toBe(false);
    expect(p.OnVal).toBe(true);
    expect(p.OffVal).toBe(false);
    expect(p.TrueVal).toBe(true);
    expect(p.FalseVal).toBe(false);
    expect(p.Int).toBe(12345);
    expect(p.NegInt).toBe(-7);
    expect(p.Float).toBe(-3.5);
    expect(p.Sci).toBe(5000);
  });

  it('keeps octal/hex/binary/sexagesimal/float-special/leading-zero scalars strings, not coerced numbers (#1053)', () => {
    const t = parseCfnTemplate(`Resources:
  R:
    Type: AWS::Fake::Type
    Properties:
      OctalAccount: 012345670123
      Mode: 0777
      Hex: 0x1A2B
      Binary: 0b1010
      Sexagesimal: 1:30
      Inf: .inf
      NegInf: -.inf
      NaN: .nan
      Underscored: 1_000
      LeadingZero: 000123456789`);
    const p = (t as any).Resources.R.Properties;
    expect(p.OctalAccount).toBe('012345670123');
    expect(typeof p.OctalAccount).toBe('string');
    expect(p.Mode).toBe('0777');
    expect(p.Hex).toBe('0x1A2B');
    expect(p.Binary).toBe('0b1010');
    expect(p.Sexagesimal).toBe('1:30');
    expect(p.Inf).toBe('.inf');
    expect(Number.isFinite(p.Inf)).toBe(false);
    expect(typeof p.Inf).toBe('string');
    expect(p.NegInf).toBe('-.inf');
    expect(typeof p.NegInf).toBe('string');
    expect(p.NaN).toBe('.nan');
    expect(typeof p.NaN).toBe('string');
    expect(p.Underscored).toBe('1_000');
    expect(typeof p.Underscored).toBe('string');
    expect(p.LeadingZero).toBe('000123456789');
    expect(typeof p.LeadingZero).toBe('string');
    expect(() => JSON.parse(JSON.stringify(p))).not.toThrow();
    expect(JSON.parse(JSON.stringify(p)).Inf).toBe('.inf');
  });

  it('rejects a non-object root', () => {
    expect(() => parseCfnTemplate('[1,2]')).toThrow();
  });

  it('a duplicated Properties key parses last-wins (does not throw)', () => {
    const t = parseCfnTemplate(`Resources:
  B:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: firstwins
      BucketName: lastwins`);
    expect((t as any).Resources.B.Properties.BucketName).toBe('lastwins');
  });

  it('a duplicated logicalId parses last-wins (does not throw)', () => {
    const t = parseCfnTemplate(`Resources:
  B:
    Type: AWS::S3::Bucket
    Properties:
      BucketName: first
  B:
    Type: AWS::SNS::Topic
    Properties:
      TopicName: second`);
    expect((t as any).Resources.B).toEqual({
      Type: 'AWS::SNS::Topic',
      Properties: { TopicName: 'second' },
    });
  });

  it('degrades a dot-less !GetAtt to a 1-element array instead of crashing the whole parse', () => {
    const t = parseCfnTemplate(`Resources:
  B:
    Type: AWS::S3::Bucket
    Properties:
      Bad: !GetAtt JustALogicalId
      Good: !GetAtt Foo.Arn`);
    const p = (t as any).Resources.B.Properties;
    expect(p.Bad).toEqual({ 'Fn::GetAtt': ['JustALogicalId'] });
    expect(p.Good).toEqual({ 'Fn::GetAtt': ['Foo', 'Arn'] });
  });
});
