import { describe, expect, it } from 'vite-plus/test';
import { maskPlaceholder, redactFinding } from '../src/report/redact.js';
import { buildStackJson } from '../src/report/report.js';
import type { Finding } from '../src/types.js';

const SECRET_A = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const SECRET_B = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

const lambdaEnvFinding = (value: string): Finding => ({
  tier: 'undeclared',
  logicalId: 'Fn',
  resourceType: 'AWS::Lambda::Function',
  path: 'Environment.Variables.API_TOKEN',
  actual: value,
  nested: true,
  freeFormKey: true,
});

describe('#1308 sha256 distinguisher for masked values', () => {
  it('two DIFFERENT same-length secrets produce DIFFERENT placeholders', () => {
    expect(SECRET_A.length).toBe(SECRET_B.length);
    const a = maskPlaceholder(SECRET_A);
    const b = maskPlaceholder(SECRET_B);
    expect(a.startsWith('<redacted:36 chars:')).toBe(true);
    expect(b.startsWith('<redacted:36 chars:')).toBe(true);
    expect(a).not.toBe(b);
  });

  it('the SAME secret produces a STABLE placeholder across calls (deterministic across runs)', () => {
    expect(maskPlaceholder(SECRET_A)).toBe(maskPlaceholder(SECRET_A));
  });

  it('the placeholder never leaks the plaintext', () => {
    expect(maskPlaceholder(SECRET_A)).not.toContain(SECRET_A);
  });
});

describe('#1308 redacted:true json marker', () => {
  it('a redacted --json finding carries redacted: true (out-of-band marker)', () => {
    const { json } = buildStackJson([lambdaEnvFinding(SECRET_A)], 'stack (us-east-1)');
    const el = json.findings[0] as Finding & { redacted?: true };
    expect(el.redacted).toBe(true);
    expect(JSON.stringify(json)).toContain('"redacted":true');
  });

  it('a NON-secret finding carries NO redacted marker', () => {
    const normal: Finding = {
      tier: 'declared',
      logicalId: 'Fn',
      resourceType: 'AWS::Lambda::Function',
      path: 'Timeout',
      desired: 30,
      actual: 900,
    };
    const { json } = buildStackJson([normal], 'stack (us-east-1)');
    const el = json.findings[0] as Finding & { redacted?: true };
    expect(el.redacted).toBeUndefined();
    expect(JSON.stringify(json)).not.toContain('"redacted"');
  });

  it('redactFinding sets redacted: true on the masked copy and leaves non-secret findings untouched', () => {
    const secret = redactFinding(lambdaEnvFinding(SECRET_A));
    expect(secret.redacted).toBe(true);
    const nonSecret = redactFinding({
      resourceType: 'AWS::Lambda::Function',
      path: 'Timeout',
      actual: 900,
    });
    expect((nonSecret as { redacted?: true }).redacted).toBeUndefined();
  });
});
