import { describe, expect, it } from 'vite-plus/test';
import { buildStackJson, formatFinding, jPair } from '../src/report/report.js';
import type { Finding } from '../src/types.js';

const RLO = '‮';
const ZWSP = '​';
const HOSTILE_VALUE = `abc${RLO}desired=SAFE${ZWSP}`;

const snsFinding: Finding = {
  tier: 'undeclared',
  logicalId: 'Topic',
  resourceType: 'AWS::SNS::Topic',
  path: 'DisplayName',
  actual: HOSTILE_VALUE,
};

describe('#1307 report VALUE bidi/zero-width escaping (TEXT path)', () => {
  it('formatFinding escapes a raw U+202E / U+200B in an undeclared VALUE to \\u{...}', () => {
    const out = formatFinding(snsFinding);
    expect(out).not.toContain(RLO);
    expect(out).not.toContain(ZWSP);
    expect(out).toContain('\\u{202E}');
    expect(out).toContain('\\u{200B}');
    expect(out).toContain('actual =');
    expect(out).toContain('abc\\u{202E}desired=SAFE\\u{200B}');
  });

  it('escapes bidi/zero-width in a declared desired/actual scalar PAIR (jPair path)', () => {
    const declared: Finding = {
      tier: 'declared',
      logicalId: 'Topic',
      resourceType: 'AWS::SNS::Topic',
      path: 'DisplayName',
      desired: 'safe',
      actual: HOSTILE_VALUE,
    };
    const out = formatFinding(declared);
    expect(out).not.toContain(RLO);
    expect(out).not.toContain(ZWSP);
    expect(out).toContain('\\u{202E}');
    expect(out).toContain('\\u{200B}');
  });

  it('jPair escapes bidi/zero-width in both the short and windowed (long-value) branches', () => {
    const short = jPair('safe', HOSTILE_VALUE);
    expect(short.b).not.toContain(RLO);
    expect(short.b).not.toContain(ZWSP);
    expect(short.b).toContain('\\u{202E}');
    expect(short.b).toContain('\\u{200B}');

    const prefix = 'x'.repeat(300);
    const long = jPair(`${prefix}safe`, `${prefix}${RLO}evil${ZWSP}`);
    expect(long.b).not.toContain(RLO);
    expect(long.b).not.toContain(ZWSP);
    expect(long.b).toContain('\\u{202E}');
    expect(long.b).toContain('\\u{200B}');
  });

  it('a benign VALUE (CJK, emoji, printable) is NOT over-escaped', () => {
    const benign: Finding = {
      tier: 'undeclared',
      logicalId: 'Topic',
      resourceType: 'AWS::SNS::Topic',
      path: 'DisplayName',
      actual: '日本語-héllo \u{1F600}',
    };
    const out = formatFinding(benign);
    expect(out).toContain('日本語-héllo \u{1F600}');
    expect(out).not.toContain('\\u{');
  });

  it('the --json payload stays byte-faithful (raw controls preserved, NOT escaped)', () => {
    const { json } = buildStackJson([snsFinding], 'MyStack');
    const serialized = JSON.stringify(json);
    const parsed = JSON.parse(serialized) as {
      findings: { actual: string }[];
    };
    expect(parsed.findings[0].actual).toBe(HOSTILE_VALUE);
    expect(parsed.findings[0].actual).toContain(RLO);
    expect(parsed.findings[0].actual).toContain(ZWSP);
    expect(serialized).not.toContain('\\u{202E}');
    expect(serialized).not.toContain('\\u{200B}');
  });
});
