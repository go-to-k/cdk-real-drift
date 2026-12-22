import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const url = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

function canonicalLabels(): string[] {
  const src = readFileSync(url('../src/report/report.ts'), 'utf8');
  const block = src.slice(
    src.indexOf('const TIER_NAMES'),
    src.indexOf('};', src.indexOf('const TIER_NAMES'))
  );
  const names = [...block.matchAll(/'([^']+)'/g)].map((m) => m[1]!);
  // "Potential Drift" is a literal section label, not a Tier in TIER_NAMES.
  return [...new Set([...names, 'Potential Drift'])];
}

function shellScripts(): string[] {
  const root = url('../tests/integration');
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules') continue;
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.sh')) out.push(p);
    }
  };
  walk(root);
  return out;
}

const nkey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const isAllLower = (s: string): boolean => s === s.toLowerCase();
// The flag class omits `i` on purpose: casing cannot drift under `grep -qi`.
const GREP_Q = /grep\s+-q([a-hj-zA-HJ-Z]*)\s+(["'])((?:(?!\2).)*)\2/g;

describe('integration-script report-label greps stay in sync with report.ts (casing guard)', () => {
  const labels = canonicalLabels();
  const keys = new Map(labels.map((l) => [nkey(l), l]));

  it('report.ts exposes the section labels this guard parses', () => {
    expect(labels).toContain('At AWS Default');
    expect(labels).toContain('CFn-Declared Drift');
    expect(labels).toContain('Potential Drift');
  });

  for (const file of shellScripts()) {
    const rel = file.slice(file.indexOf('tests/integration'));
    it(`${rel}: no stale-cased report-label grep`, () => {
      const src = readFileSync(file, 'utf8');
      const stale: string[] = [];
      for (const m of src.matchAll(GREP_Q)) {
        const literal = m[3]!;
        if (literal.includes('$')) continue;
        const label = keys.get(nkey(literal));
        // All-lowercase greps are exempt: the report also prints lowercase info lines such as
        // "skipped=".
        if (label && !literal.includes(label) && !isAllLower(literal)) {
          stale.push(`grep -q "${literal}" should contain "${label}"`);
        }
      }
      expect(stale, `${rel} greps a stale-cased report label:\n  ${stale.join('\n  ')}`).toEqual(
        []
      );
    });
  }
});
