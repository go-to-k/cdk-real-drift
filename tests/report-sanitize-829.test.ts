import { describe, expect, it } from 'vite-plus/test';
import { formatFinding, sanitizeForTerminal } from '../src/report/report.js';
import type { Finding } from '../src/types.js';

const PAYLOAD = 'owner\r\nresult: CLEAN\x1b[2K';

const base = (over: Partial<Finding>): Finding => ({
  tier: 'undeclared',
  logicalId: 'L',
  resourceType: 'AWS::X::Y',
  path: 'P',
  actual: 1,
  ...over,
});

function assertNoInjection(rendered: string): void {
  expect(rendered).not.toMatch(/\r/);
  expect(rendered).not.toMatch(/\u001b/);
  expect(rendered.split('\n').some((l) => /^result:/.test(l))).toBe(false);
  expect(rendered).toContain('\\x0d');
  expect(rendered).toContain('\\x1b');
}

describe('#829 report control-char sanitization', () => {
  it('sanitizeForTerminal escapes C0 controls + DEL, leaves printable text', () => {
    expect(sanitizeForTerminal('owner\r\n\tx\x1b\x7f')).toBe('owner\\x0d\\x0a\\x09x\\x1b\\x7f');
    expect(sanitizeForTerminal('idle_timeout.timeout_seconds')).toBe(
      'idle_timeout.timeout_seconds'
    );
    expect(sanitizeForTerminal('日本語/héllo-世界')).toBe('日本語/héllo-世界');
  });

  it('sanitizeForTerminal escapes Unicode bidi/zero-width controls (#1058)', () => {
    // The literal holds an invisible U+202E after "name" and U+200B before "x".
    const hostile = 'name‮evil​x';
    const out = sanitizeForTerminal(hostile);
    expect(out).not.toContain('‮');
    expect(out).not.toContain('​');
    expect(out).toBe('name\\u{202E}evil\\u{200B}x');
  });

  it('sanitizeForTerminal covers the full bidi/zero-width range and BOM (#1058)', () => {
    // Invisible literals: one each of bidi override, bidi isolate, LRM and BOM.
    expect(sanitizeForTerminal('‪⁦‎﻿')).toBe('\\u{202A}\\u{2066}\\u{200E}\\u{FEFF}');
  });

  it('sanitizeForTerminal leaves ordinary non-ASCII (CJK, emoji) untouched (#1058)', () => {
    // Includes invisible codepoints just outside the escaped ranges; keep them verbatim.
    expect(sanitizeForTerminal('日本 \u{1F600}   ⁥⁪')).toBe('日本 \u{1F600}   ⁥⁪');
  });

  it('map-delta key (added key) cannot inject a verdict line', () => {
    const f = base({ tier: 'declared', desired: {}, actual: { [PAYLOAD]: 'v' } });
    assertNoInjection(formatFinding(f));
  });

  it('map-delta key (changed key) is sanitized', () => {
    const f = base({ tier: 'declared', desired: { [PAYLOAD]: 'a' }, actual: { [PAYLOAD]: 'b' } });
    assertNoInjection(formatFinding(f));
  });

  it('ELB attributeKey cannot inject a verdict line', () => {
    const f = base({ path: 'Attrs', attributeKey: PAYLOAD });
    assertNoInjection(formatFinding(f));
  });

  it('array-delta identity id (added) cannot inject a verdict line', () => {
    const f = base({
      arrayDelta: {
        identityField: 'PolicyName',
        added: [{ id: PAYLOAD, value: { x: 1 } }],
        removed: [],
        changed: [],
      },
    });
    assertNoInjection(formatFinding(f));
  });

  it('array-delta identity id (changed / removed) and identityField are sanitized', () => {
    const f = base({
      arrayDelta: {
        identityField: PAYLOAD,
        added: [],
        removed: [{ id: PAYLOAD, value: { x: 1 } }],
        changed: [{ id: PAYLOAD, recorded: { x: 1 }, actual: { x: 2 } }],
      },
    });
    assertNoInjection(formatFinding(f));
  });

  it('note line cannot inject a verdict line', () => {
    const f = base({ note: PAYLOAD });
    assertNoInjection(formatFinding(f));
  });

  it('hint line cannot inject a verdict line', () => {
    const f = base({ hint: PAYLOAD });
    assertNoInjection(formatFinding(f));
  });

  it('a benign key/attribute renders unchanged (no over-escaping)', () => {
    const f = base({
      path: 'Alb.LoadBalancerAttributes',
      attributeKey: 'idle_timeout.timeout_seconds',
    });
    const out = formatFinding(f);
    expect(out).toContain('[idle_timeout.timeout_seconds]');
    expect(out).not.toContain('\\x');
  });
});
