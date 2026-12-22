// Runs the built CLI: run `vp pack` before `vp test run`.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vite-plus/test';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));

function run(args: string[], cwd?: string) {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

const VERBS = ['record', 'ignore', 'revert'] as const;

describe('--json emits [] (never empty stdout) on a whole-run failure (#943/#988/#989)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  describe('a bad flag (parseCommonArgs throw) still yields stdout "[]" and exit 2', () => {
    for (const verb of [...VERBS, 'check'] as const) {
      it(`${verb} --json --bogus`, () => {
        const { status, stdout, stderr } = run([verb, '--json', '--bogus']);
        expect(status).toBe(2);
        expect(JSON.parse(stdout)).toEqual([]);
        expect(stdout.trim()).toBe('[]');
        expect(stderr).toContain('unknown option');
      });
    }

    it('text mode (no --json) leaves stdout empty on the same bad flag', () => {
      const { status, stdout, stderr } = run(['record', '--bogus']);
      expect(status).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain('unknown option');
    });
  });

  describe('a malformed .cdkrd/ignore.yaml (loadConfig throw) still yields stdout "[]" and exit 2', () => {
    function badConfigDir(): string {
      const dir = mkdtempSync(join(tmpdir(), 'cdkrd-json-'));
      dirs.push(dir);
      mkdirSync(join(dir, '.cdkrd'), { recursive: true });
      writeFileSync(join(dir, '.cdkrd', 'ignore.yaml'), 'ignores:\n  - {\n'); // Deliberately unbalanced YAML, to force a parse error.
      return dir;
    }

    for (const verb of VERBS) {
      it(`${verb} --json under a broken ignore.yaml`, () => {
        const { status, stdout, stderr } = run([verb, '--json'], badConfigDir());
        expect(status).toBe(2);
        expect(JSON.parse(stdout)).toEqual([]);
        expect(stdout.trim()).toBe('[]');
        expect(stderr).toMatch(/error:/);
      });
    }

    it('text mode leaves stdout empty under the same broken config', () => {
      const { status, stdout } = run(['record'], badConfigDir());
      expect(status).toBe(2);
      expect(stdout).toBe('');
    });
  });

  describe('an unknown command under --json still yields stdout "[]" and exit 2 (#1063)', () => {
    it('a mistyped command (chek) --json', () => {
      const { status, stdout, stderr } = run(['chek', '--json']);
      expect(status).toBe(2);
      expect(JSON.parse(stdout)).toEqual([]);
      expect(stdout.trim()).toBe('[]');
      expect(stderr).toContain('unknown command');
    });

    it('--json before the command (chek --json order-independent)', () => {
      const { status, stdout } = run(['--json', 'chek']);
      expect(status).toBe(2);
      expect(JSON.parse(stdout)).toEqual([]);
      expect(stdout.trim()).toBe('[]');
    });

    it('flag-first `cdkrd --json` with no verb', () => {
      const { status, stdout } = run(['--json']);
      expect(status).toBe(2);
      expect(JSON.parse(stdout)).toEqual([]);
      expect(stdout.trim()).toBe('[]');
    });

    it('text mode leaves stdout empty on an unknown command', () => {
      const { status, stdout, stderr } = run(['chek']);
      expect(status).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain('unknown command');
    });
  });
});
