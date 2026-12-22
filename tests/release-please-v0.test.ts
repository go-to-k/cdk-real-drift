import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vite-plus/test';

const url = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

type WorkflowStep = { run?: string; name?: string; uses?: string; with?: Record<string, unknown> };

function publishJob(): {
  publish: {
    if?: string;
    environment?: string;
    permissions?: Record<string, string>;
    steps: WorkflowStep[];
  };
  guard: WorkflowStep;
} {
  const workflow = parseYaml(readFileSync(url('../.github/workflows/release.yml'), 'utf8'));
  const publish = workflow.jobs?.publish;
  expect(publish, 'publish job missing from release.yml').toBeDefined();
  const guard = (publish.steps as WorkflowStep[]).find((s) => s.run?.includes('"$MAJOR" != "0"'));
  expect(guard, 'v0 guard step missing from the publish job').toBeDefined();
  return { publish, guard: guard! };
}

describe('release-please v0 fence', () => {
  it('bump-minor-pre-major keeps breaking changes below 1.0.0', () => {
    const config = JSON.parse(readFileSync(url('../release-please-config.json'), 'utf8'));
    const pkg = config.packages?.['.'];
    expect(pkg).toBeDefined();
    expect(pkg['release-type']).toBe('node');
    expect(pkg['bump-minor-pre-major']).toBe(true);
  });

  it('release PR titles keep the chore(release) convention', () => {
    const config = JSON.parse(readFileSync(url('../release-please-config.json'), 'utf8'));
    const pattern = config.packages?.['.']?.['pull-request-title-pattern'];
    expect(pattern).toMatch(/^chore\(release\): /);
    expect(pattern).toContain('${version}');
  });

  it('the tracked versions are still 0.x', () => {
    const manifest = JSON.parse(readFileSync(url('../.release-please-manifest.json'), 'utf8'));
    expect(manifest['.']).toMatch(/^0\./);
    const pkg = JSON.parse(readFileSync(url('../package.json'), 'utf8'));
    expect(pkg.version).toMatch(/^0\./);
  });

  it('the publish job refuses a non-0 major before npm publish', () => {
    const { publish, guard } = publishJob();
    expect(publish.if).toBe("${{ needs.release-please.outputs.release_created == 'true' }}");
    expect(publish.permissions?.['id-token']).toBe('write');
    expect(publish.environment).toBe('npm-publish');

    const publishSteps = publish.steps;
    expect(publishSteps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with?.ref).toBe(
      '${{ needs.release-please.outputs.sha }}'
    );
    const tagGuard = publishSteps.find((s) => s.run?.includes('"$tagged" != "$SHA"'));
    expect(tagGuard, 'tag-commit guard step missing from the publish job').toBeDefined();
    expect(tagGuard!.run!).toMatch(/if \[ "\$tagged" != "\$SHA" \]; then\n[^]*?\bexit 1\n/);

    // Bound each arm at its first `fi` so a sibling arm's `exit 1` cannot satisfy the match.
    const pkgArm = guard.run!.match(/if \[ "\$PKG_VERSION" != "\$VERSION" \]; then\n([^]*?)\nfi\n/);
    expect(pkgArm, 'PKG_VERSION mismatch arm missing').not.toBeNull();
    expect(pkgArm![1]).toContain('exit 1');
    const majorArm = guard.run!.match(/if \[ "\$MAJOR" != "0" \]; then\n([^]*?)\nfi\n/);
    expect(majorArm, 'MAJOR != 0 arm missing').not.toBeNull();
    expect(majorArm![1]).toContain('exit 1');
    // The default arm must be the guard's last, or the lazy match can borrow a later arm's `exit
    // 1`.
    expect(guard.run).toContain('0.*)');
    expect(guard.run).toMatch(/\*\)\n[^]*?\bexit 1\n/);

    const steps = publish.steps;
    const guardIndex = steps.indexOf(guard);
    // Exact pin: publish is staged, never direct, so each release waits for a maintainer's 2FA
    // approval.
    const publishIndex = steps.findIndex((s) => s.run?.trim() === 'npm stage publish');
    expect(
      publishIndex,
      'no step whose run is exactly `npm stage publish` (a flag change must update this pin)'
    ).toBeGreaterThan(-1);
    expect(
      steps.some((s) => /(^|\s)npm publish(\s|$)/m.test(s.run ?? '')),
      'a direct `npm publish` bypasses the staged approval'
    ).toBe(false);
    expect(guardIndex, 'v0 guard must run before npm publish').toBeLessThan(publishIndex);
  });

  it('the guard, executed under bash, rejects a v1 tag and passes a matching 0.x', () => {
    const { guard } = publishJob();
    const runGuard = (opts: {
      tag: string;
      major: string;
      pkgVersion: string;
    }): { status: number; output: string } => {
      const dir = mkdtempSync(join(tmpdir(), 'rp-v0-guard-'));
      try {
        writeFileSync(
          join(dir, 'package.json'),
          JSON.stringify({ name: 'stub', version: opts.pkgVersion })
        );
        try {
          execFileSync('bash', ['-c', guard.run!], {
            cwd: dir,
            env: { ...process.env, TAG_NAME: opts.tag, MAJOR: opts.major },
            stdio: 'pipe',
          });
          return { status: 0, output: '' };
        } catch (e) {
          const err = e as { status?: number; stdout?: Buffer | string; stderr?: Buffer | string };
          return {
            status: err.status ?? 1,
            output: `${String(err.stdout ?? '')}${String(err.stderr ?? '')}`,
          };
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    // Require `::error::` (stdout) as well as non-zero exit, to tell a guard refusal from a crash.
    const v1 = runGuard({ tag: 'v1.0.0', major: '1', pkgVersion: '1.0.0' });
    expect(v1.status).not.toBe(0);
    expect(v1.output).toContain('::error::');
    const mismatch = runGuard({ tag: 'v0.28.0', major: '0', pkgVersion: '0.27.0' });
    expect(mismatch.status).not.toBe(0);
    expect(mismatch.output).toContain('::error::');
    expect(runGuard({ tag: 'v0.28.0', major: '0', pkgVersion: '0.28.0' }).status).toBe(0);
  });

  it('the release-please action is pinned to a full commit sha', () => {
    const workflow = parseYaml(readFileSync(url('../.github/workflows/release.yml'), 'utf8'));
    const steps: Array<{ uses?: string }> = workflow.jobs['release-please'].steps;
    const action = steps.find((s) => s.uses?.startsWith('googleapis/release-please-action@'));
    expect(action).toBeDefined();
    expect(action?.uses).toMatch(/@[0-9a-f]{40}( |$)/);
  });

  /**
   * release-please splices before the first `##`/`###` version header preceded by a newline: keep
   * the title block above it, and use H2 for every version header.
   */
  it('release-please splices the next entry at the TOP of CHANGELOG.md', () => {
    const changelog = readFileSync(url('../CHANGELOG.md'), 'utf8');
    // Copy of release-please's DEFAULT_VERSION_HEADER_REGEX; re-check it whenever the action's
    // pinned sha is bumped.
    const spliceAt = changelog.search(/\n###? v?[0-9[]/s);
    const firstHeaderAt = changelog.search(/^#{1,3} v?[0-9[]/m);
    expect(spliceAt, 'the updater finds no version header to splice in front of').toBeGreaterThan(
      -1
    );
    expect(firstHeaderAt, 'CHANGELOG.md carries no version header at all').toBeGreaterThan(-1);
    // +1 because the match includes the preceding newline.
    expect(
      spliceAt + 1,
      'release-please would splice the next release BELOW the newest entry — restore the title ' +
        'block above the first version header (go-to-k/cdkd#2503)'
    ).toBe(firstHeaderAt);
  });

  it('every version header is the H2 form release-please emits', () => {
    const changelog = readFileSync(url('../CHANGELOG.md'), 'utf8');
    const h1Versions = changelog.match(/^# v?[0-9[].*$/gm) ?? [];
    expect(
      h1Versions,
      "H1 version header(s) in CHANGELOG.md — the updater's `/\\n###? v?[0-9[]/` cannot see " +
        'them, so an entry above one is skipped. Convert to `## [`'
    ).toEqual([]);
    // A floor, never an equality: the count grows each release. Re-measure only if entries are
    // removed on purpose.
    const h2Versions = changelog.match(/^## v?[0-9[].*$/gm) ?? [];
    expect(h2Versions.length, 'CHANGELOG.md version headers were read').toBeGreaterThanOrEqual(381);
  });
});
