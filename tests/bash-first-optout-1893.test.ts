import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';

// Re-probe: ask `claude -p` if `Do your work through the Bash tool` is in context;
// CLAUDE_CODE_THRIFTY_SONIC=1 gives PRESENT, 0 or unset gives ABSENT.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SETTINGS = path.join(ROOT, '.claude', 'settings.json');

const PROJECT_DIR_PREFIX = '${CLAUDE_PROJECT_DIR:-.}';
const WORKTREE_GUARD_SCRIPT = '.claude/hooks/worktree-guard.sh';
const LOCAL_SETTINGS = '.claude/settings.local.json';

const PINNED_OFF = '0';

/** Bump version and date only after re-running the probe with the pin at both "1" and "0". */
const PROBED_CLAUDE_VERSION = '2.1.263';
const PROBED_ON = '2026-09-07';

function minorOf(version: string): string {
  return version.split('.').slice(0, 2).join('.');
}

/**
 * Only a missing binary returns undefined; an unreadable version must throw, or the case silently
 * passes.
 */
function installedClaudeVersion(): string | undefined {
  const bin = process.env['CDKRD_CLAUDE_BIN'] ?? 'claude';
  const res = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 30_000 });
  if (res.error) {
    const code = (res.error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') return undefined;
    throw new Error(`\`${bin} --version\` could not be run: ${code ?? res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`\`${bin} --version\` exited ${res.status}: ${(res.stderr ?? '').trim()}`);
  }
  const out = (res.stdout ?? '').trim();
  const version = /^(\d+\.\d+\.\d+)/.exec(out)?.[1];
  if (version === undefined) {
    throw new Error(
      `no version could be read from \`${bin} --version\` (${JSON.stringify(out)}). ` +
        'If Claude Code reworked that line, re-run both probe arms from this ' +
        "file's header before touching this test."
    );
  }
  return version;
}

interface HookSpec {
  type?: string;
  command?: string;
}
interface HookEntry {
  matcher?: string;
  hooks?: HookSpec[];
}
interface Settings {
  env?: Record<string, string>;
  hooks?: Record<string, HookEntry[]>;
}

const settings = JSON.parse(readFileSync(SETTINGS, 'utf8')) as Settings;

/**
 * Mirrors Claude Code 2.1.263: ''/`*` match all; `[a-zA-Z0-9_|, -]+` is a name list; else RegExp
 * (invalid: none).
 */
function selectsTool(matcher: string | undefined, tool: string): boolean {
  const m = matcher ?? '';
  if (m === '' || m === '*') return true;
  if (/^[a-zA-Z0-9_|, -]+$/.test(m)) {
    return m
      .split(/[|,]/)
      .map((a) => a.trim())
      .filter(Boolean)
      .includes(tool);
  }
  try {
    return new RegExp(m).test(tool);
  } catch {
    return false;
  }
}

/**
 * The command must be exactly prefix + one `.sh` path, so a comment, `&&` tail or wrapper can't
 * pass for the gate.
 */
function registeredScript(hook: HookSpec | undefined): string | undefined {
  if (hook?.type !== 'command') return undefined;
  const command = hook.command;
  if (!command?.startsWith(PROJECT_DIR_PREFIX)) return undefined;
  const rest = command.slice(PROJECT_DIR_PREFIX.length);
  return /^\/[\w./-]+\.sh$/.test(rest) ? rest.slice(1) : undefined;
}

function entriesRunningScript(event: string, script: string): HookEntry[] {
  return (settings.hooks?.[event] ?? []).filter((e) =>
    (e.hooks ?? []).some((h) => registeredScript(h) === script)
  );
}

describe('.claude/settings.json bash-first opt-out (go-to-k/cdk-real-drift#1893)', () => {
  it('pins CLAUDE_CODE_THRIFTY_SONIC off', () => {
    const value = settings.env?.CLAUDE_CODE_THRIFTY_SONIC;
    expect(
      value,
      'env.CLAUDE_CODE_THRIFTY_SONIC is missing from .claude/settings.json; ' +
        'without it a contributor in the bash-first cohort silently loses ' +
        'worktree-guard, the one gate protecting the main checkout from a ' +
        'concurrent lane'
    ).toBeDefined();
    // Don't coerce with String(): Claude Code's `env` expects strings, so a JSON number 0 must
    // fail.
    expect(value).toBe(PINNED_OFF);
  });

  it('still has the file-tool-only surface the pin protects', () => {
    const guard = entriesRunningScript('PreToolUse', WORKTREE_GUARD_SCRIPT);
    expect(guard.length, `expected exactly one entry running ${WORKTREE_GUARD_SCRIPT}`).toBe(1);
    expect(existsSync(path.join(ROOT, WORKTREE_GUARD_SCRIPT))).toBe(true);
    expect(() => accessSync(path.join(ROOT, WORKTREE_GUARD_SCRIPT), constants.X_OK)).not.toThrow();
    const staged = spawnSync(
      'git',
      ['-C', ROOT, 'ls-files', '--stage', '--', WORKTREE_GUARD_SCRIPT],
      { encoding: 'utf8' }
    );
    expect(staged.status).toBe(0);
    expect(
      (staged.stdout ?? '').split(/\s/)[0],
      `${WORKTREE_GUARD_SCRIPT} is not mode 100755 in the index; a fresh clone ` +
        'would get a non-executable hook, which exits 126 and does not block'
    ).toBe('100755');
    const guardMatcher = guard[0]?.matcher;
    for (const tool of ['Edit', 'Write', 'NotebookEdit']) {
      expect(selectsTool(guardMatcher, tool), `guard no longer selects ${tool}`).toBe(true);
    }
    expect(selectsTool(guardMatcher, 'Bash')).toBe(false);
  });

  it('keeps the local override out of the repo', () => {
    // Use `-v` and assert the source: a developer's global gitignore would otherwise satisfy the
    // check.
    const ignored = spawnSync('git', ['-C', ROOT, 'check-ignore', '-v', LOCAL_SETTINGS], {
      encoding: 'utf8',
    });
    expect(
      ignored.status,
      `${LOCAL_SETTINGS} is not ignored by git; a committed one would outrank ` +
        '.claude/settings.json and silently beat the bash-first pin'
    ).toBe(0);
    expect(
      (ignored.stdout ?? '').trim(),
      `${LOCAL_SETTINGS} is ignored, but not by this repo's own .gitignore — a ` +
        "global or per-user ignore file covers it on THIS machine and nobody else's"
    ).toMatch(/^\.gitignore:/);

    const tracked = spawnSync('git', ['-C', ROOT, 'ls-files', '--', LOCAL_SETTINGS], {
      encoding: 'utf8',
    });
    expect(tracked.status).toBe(0);
    expect(
      (tracked.stdout ?? '').trim(),
      `${LOCAL_SETTINGS} is TRACKED; being gitignored does not untrack a file that ` +
        'was already added'
    ).toBe('');
  });

  it('still runs on the Claude Code line the pin was measured against', () => {
    expect(PROBED_CLAUDE_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(PROBED_ON).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const installed = installedClaudeVersion();
    if (installed === undefined) {
      return;
    }

    expect(
      minorOf(installed),
      `the bash-first pin was measured against Claude Code ${PROBED_CLAUDE_VERSION} ` +
        `on ${PROBED_ON}; ${installed} is a different line. Re-run BOTH probe arms ` +
        'from the header above (value flipped to "1" must answer PRESENT, "0" must ' +
        'answer ABSENT), then update PROBED_CLAUDE_VERSION and PROBED_ON together. ' +
        'Do not bump them without re-probing.'
    ).toBe(minorOf(PROBED_CLAUDE_VERSION));
  }, 60_000);
});
