import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = path.join(ROOT, '.claude', 'settings.json');

const REQUIRED: Record<string, string[]> = {
  'bughunt-clean-gate.sh': ['Bash(*git*commit*)', 'Bash(*gh*pr*create*)', 'Bash(*gh*pr*merge*)'],
  'stale-base-gate.sh': ['Bash(*git*push*)'],
  'deploy-autoarm-gate.sh': ['Bash(*deploy*)', 'Bash(*create-stack*)', 'Bash(*update-stack*)'],
};
interface GateHook {
  name: string;
  condition: string;
}

function gateHooks(): GateHook[] {
  const settings = JSON.parse(readFileSync(SETTINGS, 'utf8')) as {
    hooks?: {
      PreToolUse?: { matcher?: string; if?: string; hooks?: { command?: string; if?: string }[] }[];
    };
  };
  const out: GateHook[] = [];
  for (const matcher of settings.hooks?.PreToolUse ?? []) {
    for (const hook of matcher.hooks ?? []) {
      const command = hook.command ?? '';
      if (!command.includes('.claude/hooks/')) continue;
      out.push({
        name: path.basename(command.split(/\s+/)[0] ?? command),
        condition: matcher.if ?? hook.if ?? '',
      });
    }
  }
  return out;
}

describe('PreToolUse gate matchers (go-to-k/cdk-real-drift#1786, go-to-k/cdk-real-drift#1801)', () => {
  const hooks = gateHooks();
  const patternsOf = (gate: string) =>
    hooks.filter((h) => h.name === gate && h.condition).map((h) => h.condition);

  it('finds the repo gate hooks', () => {
    const names = new Set(hooks.map((h) => h.name));
    expect(names.has('bughunt-clean-gate.sh')).toBe(true);
    expect(names.has('stale-base-gate.sh')).toBe(true);
    expect(names.has('deploy-autoarm-gate.sh')).toBe(true);
  });

  it('no `if` joins patterns with `or` — that matches nothing and disables the hook', () => {
    const joined = hooks
      .filter((h) => / or |\|\||&&(?![^)]*\))/.test(h.condition))
      .map((h) => `${h.name}: ${h.condition}`);
    expect(
      joined,
      'an `if` takes ONE pattern; give the gate a second ENTRY instead of joining'
    ).toEqual([]);
  });

  it('every `if` holds a single well-formed Bash(...) pattern', () => {
    const malformed = hooks
      .filter((h) => h.condition)
      .filter((h) => !/^Bash\([^()]*\)$/.test(h.condition))
      .map((h) => `${h.name}: ${h.condition}`);
    expect(malformed).toEqual([]);
  });

  it('every gate hook in settings.json is accounted for in the required table', () => {
    const undeclared = [...new Set(hooks.map((h) => h.name))].filter(
      (n) => !(n in REQUIRED) && n !== 'worktree-guard.sh'
    );
    expect(undeclared, 'a new gate must declare which commands select it').toEqual([]);
    const missing = Object.keys(REQUIRED).filter((n) => patternsOf(n).length === 0);
    expect(missing, 'REQUIRED names a gate settings.json no longer wires').toEqual([]);
  });

  for (const [gate, patterns] of Object.entries(REQUIRED)) {
    it(`${gate} is selected for every command it guards`, () => {
      const present = patternsOf(gate);
      const gaps = patterns.filter((p) => !present.includes(p));
      expect(gaps, `${gate} is missing an entry for ${gaps.join(', ')}`).toEqual([]);
    });
  }

  it('a flag between the command and its verb still selects the gate', () => {
    const globToRe = (pattern: string) =>
      new RegExp(
        `^${pattern
          .replace(/^Bash\(/, '')
          .replace(/\)$/, '')
          .split('*')
          .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('.*')}$`
      );
    const spellings = [
      'git commit -m x',
      'git -C /w/t commit -m x',
      'git -c user.name=t commit -m x',
      'cd /w/t && git commit -m x',
      'git add -A && git commit -m x',
    ];
    const commitPatterns = hooks
      .filter((h) => h.name === 'bughunt-clean-gate.sh')
      .map((h) => h.condition);
    for (const spelling of spellings) {
      expect(
        commitPatterns.some((p) => globToRe(p).test(spelling)),
        `no bughunt-clean-gate pattern selects: ${spelling}`
      ).toBe(true);
    }
    const ghPatterns = hooks
      .filter((h) => h.name === 'bughunt-clean-gate.sh')
      .map((h) => h.condition);
    for (const spelling of ['gh pr create --fill', 'gh -R go-to-k/x pr create --fill']) {
      expect(
        ghPatterns.some((p) => globToRe(p).test(spelling)),
        `no bughunt-clean-gate pattern selects: ${spelling}`
      ).toBe(true);
    }
  });

  it('the guarded-verb patterns are unanchored, so a compound command still selects', () => {
    const anchored = hooks
      .filter((h) => /^Bash\((git|gh)\b/.test(h.condition))
      .map((h) => `${h.name}: ${h.condition}`);
    expect(
      anchored,
      'write Bash(*git commit*), not Bash(git commit*) — the latter misses ' +
        '`git add -A && git commit` and `cd <wt> && git commit`'
    ).toEqual([]);
  });
});
