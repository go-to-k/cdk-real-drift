import { describe, expect, it } from 'vite-plus/test';
import config from '../vite.config.js';

describe('vite.config.ts: the `check` run-task avoids the Vite+ stdout panic (#1761)', () => {
  const command = (config as { run: { tasks: Record<string, { command: string }> } }).run.tasks
    .check.command;

  it('redirects `vp check` output to a file instead of the run-task pipe', () => {
    expect(command).toMatch(/vp check\s+>\S*vpcheck\.log\s+2>&1/);
    expect(command).not.toMatch(/^\s*vp check\s*$/);
  });

  it('keeps the log out of the working tree so `git add -A` cannot sweep it up', () => {
    expect(command).toContain('node_modules/');
  });

  it('still fails the task on a real lint/format error, printing the captured output', () => {
    expect(command).toContain('cat ');
    expect(command).toContain('exit 1');
  });

  it('creates the log directory first (a fresh worktree has no node_modules/.cache)', () => {
    expect(command).toMatch(/^mkdir -p node_modules\/\.cache &&/);
  });
});
