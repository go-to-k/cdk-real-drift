import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

const ALLOWED: ReadonlyArray<{ file: string; identifier: string; reason: string }> = [
  {
    file: 'commands/resolve-stacks.ts',
    identifier: 'CloudControlClient',
    // Region probe sends no request, and its client.destroy() must not tear down shared state.
    reason: 'region probe, never sends a request',
  },
];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(p));
    else if (entry.name.endsWith('.ts')) out.push(p);
  }
  return out;
}

interface SdkImports {
  clientNames: Set<string>;
  valueExports: string[];
}

function sdkImports(source: string): SdkImports {
  const clientNames = new Set<string>();
  const valueExports: string[] = [];
  // Keep `[^}]*`: `[\s\S]*?` can start at an earlier non-SDK brace import and silently drop an SDK
  // package's clients.
  const importRe = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*'@aws-sdk\/client-[^']+'/g;
  for (const m of source.matchAll(importRe)) {
    const typeOnlyImport = m[1] !== undefined;
    for (const rawSpec of m[2]!.split(',')) {
      const trimmed = rawSpec.trim();
      if (trimmed === '') continue;
      const typeSpec = typeOnlyImport || /^type\s/.test(trimmed);
      const spec = trimmed.replace(/^type\s+/, '');
      const asMatch = /^(\S+)\s+as\s+(\S+)$/.exec(spec);
      const local = asMatch ? asMatch[2]! : spec;
      const exported = asMatch ? asMatch[1]! : spec;
      if (exported.endsWith('Client')) clientNames.add(local);
      if (!typeSpec) valueExports.push(exported);
    }
  }
  return { clientNames, valueExports };
}

function argumentSpan(source: string, openParen: number): string {
  let depth = 0;
  for (let i = openParen; i < source.length; i++) {
    const ch = source[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) return source.slice(openParen + 1, i);
    }
  }
  return source.slice(openParen + 1);
}

interface Site {
  file: string;
  identifier: string;
  line: number;
  conforms: boolean;
}

function collectSites(): Site[] {
  const sites: Site[] = [];
  for (const path of walk(SRC)) {
    const source = readFileSync(path, 'utf-8');
    const names = sdkImports(source).clientNames;
    if (names.size === 0) continue;
    const rel = path.slice(SRC.length + 1);
    for (const m of source.matchAll(/new\s+([A-Za-z0-9_$]+)\s*\(/g)) {
      const identifier = m[1]!;
      if (!names.has(identifier)) continue;
      const span = argumentSpan(source, m.index! + m[0].length - 1);
      sites.push({
        file: rel,
        identifier,
        line: source.slice(0, m.index!).split('\n').length,
        conforms: span.includes('READ_RETRY') || span.includes('CLIENT_TIMEOUTS'),
      });
    }
  }
  return sites;
}

describe('#1841 every AWS SDK client construction carries the shared config', () => {
  const sites = collectSites();

  it('finds the population (floors against a collapsed parse)', () => {
    expect(sites.length).toBeGreaterThanOrEqual(150);
    expect(new Set(sites.map((s) => s.file)).size).toBeGreaterThanOrEqual(6);
  });

  it('every construction spreads READ_RETRY or CLIENT_TIMEOUTS, or is explicitly allowed', () => {
    const violations = sites.filter(
      (s) => !s.conforms && !ALLOWED.some((a) => a.file === s.file && a.identifier === s.identifier)
    );
    expect(
      violations.map((v) => `${v.file}:${v.line} new ${v.identifier}(...)`),
      'an AWS SDK client built without the shared config bypasses the #1066 timeouts AND ' +
        'the #1841 proxy routing — spread READ_RETRY (read path) or CLIENT_TIMEOUTS ' +
        '(write path), or add a justified ALLOWED entry'
    ).toEqual([]);
  });

  it('no aggregate SDK client classes sneak past the Client-suffix binding', () => {
    const offenders: string[] = [];
    for (const path of walk(SRC)) {
      const source = readFileSync(path, 'utf-8');
      for (const exported of sdkImports(source).valueExports) {
        if (!/(Client|Command|Exception)$/.test(exported)) {
          offenders.push(`${path.slice(SRC.length + 1)}: ${exported}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('the ALLOWED list stays honest (each entry matches EXACTLY one live gap)', () => {
    for (const a of ALLOWED) {
      const matches = sites.filter(
        (s) => s.file === a.file && s.identifier === a.identifier && !s.conforms
      );
      expect(
        matches,
        `${a.file} / ${a.identifier}: a stale ALLOWED entry hides the next real gap in ` +
          'the same file — remove or tighten it'
      ).toHaveLength(1);
    }
  });
});
