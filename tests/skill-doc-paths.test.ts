import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILLS_DIR = path.join(ROOT, '.agents', 'skills');

const NON_CITABLE_ROOTS = new Set(['node_modules', 'dist', 'coverage', '.git', '.worktrees']);
const PATH_ROOTS = readdirSync(ROOT, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !NON_CITABLE_ROOTS.has(e.name))
  .map((e) => e.name);

const PATH_LIKE = /^[A-Za-z0-9_.@-]+(\/[A-Za-z0-9_.*@-]+)+$/;

function skillDocs(): string[] {
  if (!existsSync(SKILLS_DIR)) return [];
  const docs: string[] = [];
  for (const e of readdirSync(SKILLS_DIR, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const skillMd = path.join('.agents', 'skills', e.name, 'SKILL.md');
    if (existsSync(path.join(ROOT, skillMd))) docs.push(skillMd);
    const refsDir = path.join(SKILLS_DIR, e.name, 'references');
    if (existsSync(refsDir)) {
      for (const f of readdirSync(refsDir).sort()) {
        if (f.endsWith('.md')) docs.push(path.join('.agents', 'skills', e.name, 'references', f));
      }
    }
  }
  return docs;
}

function citations(rel: string): string[] {
  const text = readFileSync(path.join(ROOT, rel), 'utf8');
  const found = new Set<string>();
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    const token = m[1].trim();
    if (token.includes('<') || token.includes('>')) continue;
    if (!PATH_LIKE.test(token)) continue;
    if (!PATH_ROOTS.includes(token.split('/')[0])) continue;
    found.add(token);
  }
  return [...found].sort();
}

function resolves(citation: string): boolean {
  const segmentRe = (segment: string) =>
    new RegExp(`^${segment.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);

  const walk = (dir: string, segments: string[]): boolean => {
    if (segments.length === 0) return true;
    const [head, ...rest] = segments as [string, ...string[]];
    if (head === '**') return true;
    const here = path.join(dir, head);
    if (!head.includes('*')) {
      if (!existsSync(here)) return false;
      if (rest.length === 0) return true;
      return statSync(here).isDirectory() && walk(here, rest);
    }
    if (!existsSync(dir) || !statSync(dir).isDirectory()) return false;
    const re = segmentRe(head);
    return readdirSync(dir).some((entry) => {
      if (!re.test(entry)) return false;
      if (rest.length === 0) return true;
      const next = path.join(dir, entry);
      return statSync(next).isDirectory() && walk(next, rest);
    });
  };

  return walk(ROOT, citation.split('/'));
}

describe('skill docs cite real repo paths', () => {
  const docs = skillDocs();

  it('finds the skill docs to check', () => {
    expect(docs.length).toBeGreaterThan(0);
  });

  it('every repo path cited in a skill doc resolves', () => {
    const missing: string[] = [];
    for (const rel of docs) {
      for (const citation of citations(rel)) {
        if (!resolves(citation)) missing.push(`${rel} -> ${citation}`);
      }
    }
    expect(missing, `stale path citation(s) in skill docs:\n${missing.join('\n')}`).toEqual([]);
  });

  it('actually inspects a meaningful number of citations (the extractor is not a no-op)', () => {
    const total = docs.reduce((n, rel) => n + citations(rel).length, 0);
    // Anti-vacuity floor: scanning only the SKILL.md files, without `references/*.md`, falls
    // well below it.
    expect(total).toBeGreaterThanOrEqual(60);
  });
});

describe('hook harnesses resolve their subject from their own script path', () => {
  const HOOKS_DIR = path.join(ROOT, '.claude', 'hooks');
  const entries = existsSync(HOOKS_DIR) ? readdirSync(HOOKS_DIR).sort() : [];
  const hooks = entries.filter((f) => f.endsWith('.sh') && !f.endsWith('.test.sh'));
  const harnesses = entries.filter((f) => f.endsWith('.test.sh'));

  it('finds the hooks to check (the extractor is not a no-op)', () => {
    // Exact count, no slack: otherwise a hook and its harness could be deleted together unnoticed.
    expect(hooks.length).toBe(6);
    expect(hooks).toContain('bughunt-clean-gate.sh');
  });

  it('every hook has a harness beside it', () => {
    const unharnessed = hooks.filter((f) => !harnesses.includes(f.replace(/\.sh$/, '.test.sh')));
    expect(
      unharnessed,
      `hook(s) with no .test.sh beside them — a gate nothing exercises is a gate ` +
        `nobody has watched go red:\n${unharnessed.join('\n')}`
    ).toEqual([]);
  });

  it.each(harnesses)('%s derives its subject from its own path', (file) => {
    const text = readFileSync(path.join(HOOKS_DIR, file), 'utf8');
    const assignment =
      text.match(/^HOOK=.*$/m)?.[0] ?? text.match(/^\.\s+"\$\(cd .*_[a-z-]+\.sh"$/m)?.[0];
    expect(assignment, `${file} has no self-relative subject to check`).toBeDefined();
    expect(
      assignment,
      `${file} must resolve its hook via $(dirname "$0") or $(dirname "\${BASH_SOURCE[0]}")`
    ).toMatch(/\$\(dirname "(\$0|\$\{BASH_SOURCE\[0\]\})"\)/);
    expect(assignment, `${file} gained an env override for its subject — amend §5`).not.toMatch(
      /:-/
    );
  });
});
