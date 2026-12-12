import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vite-plus/test';
import { codexAgentDrift, renderCodexAgent } from '../scripts/gen-codex-agents.ts';

/**
 * A Claude Code session and a Codex session in this repo get the same
 * instructions, skills and hook gates. Each client reads its own layout, so the
 * parity is structural and checked here:
 *
 *   instructions  AGENTS.md (Codex reads it; Claude Code through CLAUDE.md's import)
 *   skills        .agents/skills/ (Codex), .claude/skills -> ../.agents/skills (Claude Code)
 *   reviewers     .claude/agents/*.md, generated into .codex/agents/*.toml
 *   hooks         .claude/settings.json and .codex/hooks.json run the same scripts
 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string): string => readFileSync(path.join(ROOT, rel), 'utf8');

/** Registered in .claude/settings.json only, with the reason Codex has no counterpart. */
const CLAUDE_ONLY: Record<string, string> = {};
/** Registered in .codex/hooks.json only, with the reason Claude Code needs none. */
const CODEX_ONLY: Record<string, string> = {};

interface Entry {
  matcher?: string;
  hooks?: { command?: string }[];
}
type HookFile = { hooks?: Record<string, Entry[]> };

const SCRIPT = /\.claude\/hooks\/([A-Za-z0-9._-]+\.sh)\b/;

/** `<script>` -> the `<event>:<matcher>` registrations it runs under; inline commands as `<event>:inline`. */
function registrations(file: HookFile): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [event, entries] of Object.entries(file.hooks ?? {})) {
    for (const e of entries) {
      for (const h of e.hooks ?? []) {
        const key = SCRIPT.exec(h.command ?? '')?.[1] ?? `${event}:inline`;
        out.set(key, [...(out.get(key) ?? []), `${event}:${e.matcher ?? ''}`]);
      }
    }
  }
  return out;
}

const claude = registrations(JSON.parse(read('.claude/settings.json')) as HookFile);
const codex = registrations(JSON.parse(read('.codex/hooks.json')) as HookFile);

describe('Claude Code / Codex parity', () => {
  it('Claude Code loads AGENTS.md through CLAUDE.md', () => {
    // Without a CLAUDE.md, Claude Code was measured to load no project
    // instructions at all; an `@` import is the documented way to include one.
    expect(read('CLAUDE.md').trim()).toBe('@AGENTS.md');
    expect(existsSync(path.join(ROOT, 'AGENTS.md'))).toBe(true);
  });

  it('.claude/skills is a relative symlink to the canonical .agents/skills', () => {
    const link = path.join(ROOT, '.claude', 'skills');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readlinkSync(link)).toBe('../.agents/skills');
    const skills = readdirSync(path.join(ROOT, '.agents', 'skills'));
    expect(skills.length).toBeGreaterThan(0);
    for (const s of skills) {
      const front = /^---\n([\s\S]*?)\n---\n/.exec(read(`.agents/skills/${s}/SKILL.md`))?.[1] ?? '';
      expect(front, `${s}: name must equal the directory`).toMatch(new RegExp(`^name: ${s}$`, 'm'));
      expect(front, `${s}: no description`).toMatch(/^description: \S/m);
    }
  });

  it('every .claude/agents reviewer has an up-to-date .codex/agents TOML', () => {
    // AGENTS.md and the skills dispatch these four by name.
    const names = readdirSync(path.join(ROOT, '.claude', 'agents')).sort();
    for (const n of ['code', 'security', 'spec', 'test']) {
      expect(names).toContain(`pr-${n}-reviewer.md`);
    }
    expect(codexAgentDrift(), 'run `vp run gen:codex-agents`').toEqual([]);
  });

  it('the generator reads the frontmatter as YAML, as Claude Code does', () => {
    const md = (desc: string, body = 'body'): string =>
      `---\nname: x\ndescription: ${desc}\n---\n${body}\n`;
    const desc = (d: string): string =>
      /^description = (.*)$/m.exec(renderCodexAgent(md(d)).toml)![1]!;
    expect(desc('plain text')).toBe('"plain text"');
    expect(desc('"quoted"')).toBe('"quoted"');
    expect(desc('Review changes\n  for safety')).toBe('"Review changes for safety"');
    expect(desc('text # comment')).toBe('"text"');
    // A `core.autocrlf=true` checkout renders the same TOML.
    expect(renderCodexAgent(md('a\n  b').replace(/\n/g, '\r\n')).toml).toBe(
      renderCodexAgent(md('a\n  b')).toml
    );
    for (const bad of ['', '>', '[a, b]', 'a: b: c']) {
      expect(() => renderCodexAgent(md(bad)), bad).toThrow();
    }
    expect(() => renderCodexAgent(md('ok', `a ${"'".repeat(3)} b`))).toThrow();
  });

  it('every Claude Code hook is registered for Codex, or listed as Claude-only', () => {
    expect(claude.size).toBeGreaterThanOrEqual(4);
    const missing = [...claude.keys()].filter((k) => !codex.has(k) && !(k in CLAUDE_ONLY));
    expect(missing, 'add to .codex/hooks.json or CLAUDE_ONLY with a reason').toEqual([]);
    const extra = [...codex.keys()].filter((k) => !claude.has(k) && !(k in CODEX_ONLY));
    expect(extra, 'add to .claude/settings.json or CODEX_ONLY with a reason').toEqual([]);
    // A stale exemption hides nothing but reads as coverage.
    for (const k of Object.keys(CLAUDE_ONLY)) expect(claude.has(k) && !codex.has(k), k).toBe(true);
    for (const k of Object.keys(CODEX_ONLY)) expect(codex.has(k) && !claude.has(k), k).toBe(true);
  });

  it('the same event and tool class selects each shared hook in both clients', () => {
    // Codex edits through ONE tool, `apply_patch`; its shell tool is `Bash`.
    // Claude Code registers a gate once per `if` pattern, Codex once (the
    // scripts match the command themselves), so the classes compare as sets.
    const toolClass = (reg: string): string => {
      const [event, matcher = ''] = reg.split(/:(.*)/s);
      const alts = matcher.split('|');
      const cls = alts.includes('Bash')
        ? 'shell'
        : alts.some((a) => /^(apply_patch|Edit|Write|NotebookEdit)$/.test(a))
          ? 'edit'
          : matcher;
      return `${event}:${cls}`;
    };
    const classes = (regs: string[]): string[] => [...new Set(regs.map(toolClass))].sort();
    for (const [script, regs] of claude) {
      if (!codex.has(script)) continue;
      expect(classes(codex.get(script)!), script).toEqual(classes(regs));
      if (regs.some((r) => toolClass(r).endsWith(':edit'))) {
        const codexAlts = codex.get(script)!.flatMap((r) => r.split(/:(.*)/s)[1]!.split('|'));
        expect(codexAlts, script).toContain('apply_patch');
      }
    }
  });

  it('every Codex hook resolves the script from the main checkout, not CLAUDE_PROJECT_DIR', () => {
    // Codex reads the MAIN checkout's .codex/hooks.json even from a linked
    // worktree, so the scripts come from that same tree: a worktree cut before
    // a gate change must not run the older script.
    const file = JSON.parse(read('.codex/hooks.json')) as HookFile;
    for (const entries of Object.values(file.hooks ?? {})) {
      for (const e of entries) {
        for (const h of e.hooks ?? []) {
          expect(h.command, 'Codex sets no CLAUDE_PROJECT_DIR').not.toContain('CLAUDE_PROJECT_DIR');
          expect(h.command).toMatch(
            /^"\$\(dirname "\$\(git rev-parse --path-format=absolute --git-common-dir /
          );
        }
      }
    }
  });

  it('every Codex shell hook lets an unrelated command through (no `if:` narrows it there)', () => {
    // Claude Code hands a gate only the commands its `if:` pattern selects;
    // Codex hands it every shell call, so the script must filter by itself.
    const shell = [...codex].filter(([, regs]) =>
      regs.some((r) => r.split(/:(.*)/s)[1]!.split('|').includes('Bash'))
    );
    expect(shell.length).toBeGreaterThan(0);
    for (const [script] of shell) {
      const payload = JSON.stringify({
        tool_name: 'Bash',
        tool_input: { command: 'ls' },
        cwd: ROOT,
        session_id: 'codex-parity-noop',
        turn_id: 't1',
      });
      const r = spawnSync('bash', [path.join(ROOT, '.claude', 'hooks', script)], {
        input: payload,
        encoding: 'utf8',
      });
      expect(r.status, `${script}: ${r.stderr}`).toBe(0);
    }
  });

  it('every registered script exists, is mode 100755 in the index, and never answers "ask"', () => {
    const scripts = [...new Set([...claude.keys(), ...codex.keys()])].filter((k) =>
      k.endsWith('.sh')
    );
    expect(scripts.length).toBeGreaterThan(0);
    for (const s of scripts) {
      const rel = `.claude/hooks/${s}`;
      const staged = spawnSync('git', ['-C', ROOT, 'ls-files', '--stage', '--', rel], {
        encoding: 'utf8',
      });
      expect(staged.stdout.split(/\s/)[0], `${rel} is not 100755 in the index`).toBe('100755');
      // Codex does not support `permissionDecision: "ask"`: it marks the hook
      // failed and runs the call. A shared gate must deny (exit 2) instead.
      expect(read(rel), rel).not.toMatch(/permissionDecision["']?\s*:\s*["']ask/);
    }
  });
});
