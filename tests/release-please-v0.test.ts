import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vite-plus/test';

/**
 * v0 release fence.
 *
 * cdk-real-drift deliberately stays at major version 0 — a v1.0.0 release must
 * be impossible to ship by accident. Releases are batched via release-please
 * (release-please-config.json + .github/workflows/release.yml), and the v0
 * requirement rests on two independent layers this suite pins:
 *
 *   1. `bump-minor-pre-major: true` — while the version is < 1.0.0, a
 *      breaking-change commit bumps MINOR (0.x.0), never 1.0.0. Without it,
 *      release-please's default maps a `feat!:` / BREAKING CHANGE footer
 *      straight to 1.0.0.
 *   2. The publish job's guard step — it hard-fails before `npm publish`
 *      when the computed major is not 0, which also covers the paths layer 1
 *      cannot (a manual `Release-As: 1.0.0` footer, a hand-edited manifest).
 *
 * Losing either layer is silent until the wrong tag exists, so both are
 * fenced here rather than trusted — statically (each guard arm pinned to its
 * OWN `exit 1`, bounded at the arm's closing `fi` so a sibling arm's exit
 * cannot satisfy it) and dynamically (the guard's run block is executed under
 * bash against a stub package.json, the idiom
 * tests/pr-inherit-issue-labels.test.ts uses for its workflow script). The
 * version-shaped assertions on the manifest and package.json are the same
 * invariant read from the state files: they go red the moment anything moves
 * the tracked version out of 0.x, and deleting them is the deliberate act a
 * real 1.0.0 would require.
 *
 * This suite replaces tests/releaserc-header-pattern.test.ts: that one pinned
 * the semantic-release parserOpts in the now-deleted .releaserc.json (compound
 * `fix(a)+fix(b):` titles, `!` breaking markers), a concern release-please's
 * own conventional-commit parser absorbs — while compound titles stay rejected
 * at the PR gate by scripts/check-pr-title.mjs (tests/check-pr-title.test.ts).
 */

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
    // chore(release) passes the pr-title-check workflow and, squashed, does
    // not feed a feat/fix bump back into the next release computation.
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
    // Publish only runs on an actual release (the release-PR merge), never on
    // the ordinary pushes that merely update the release PR. Pinned to the
    // EXACT expression: a weakening such as `always() ||` must fail here, not
    // slip through a substring check.
    expect(publish.if).toBe("${{ needs.release-please.outputs.release_created == 'true' }}");
    // npm auth is OIDC trusted publishing; without id-token: write the publish
    // silently falls back to needing a token secret.
    expect(publish.permissions?.['id-token']).toBe('write');
    // The main-only environment the npm trusted publisher names; without it
    // a pushed branch could edit this file and publish.
    expect(publish.environment).toBe('npm-publish');

    // Build release-please's computed commit, not whatever the tag points at
    // (a tag pushed ahead of the release would be adopted), and refuse a tag
    // that disagrees with it.
    const publishSteps = publish.steps;
    expect(publishSteps.find((s) => s.uses?.startsWith('actions/checkout@'))?.with?.ref).toBe(
      '${{ needs.release-please.outputs.sha }}'
    );
    const tagGuard = publishSteps.find((s) => s.run?.includes('"$tagged" != "$SHA"'));
    expect(tagGuard, 'tag-commit guard step missing from the publish job').toBeDefined();
    expect(tagGuard!.run!).toMatch(/if \[ "\$tagged" != "\$SHA" \]; then\n[^]*?\bexit 1\n/);

    // Pin each guard arm with its own exit 1 — the run block carries several
    // `exit 1`s, so a bare toContain('exit 1') would stay green if one arm
    // were softened to a warning. Each if-arm's body is bounded at its FIRST
    // `fi` line before asserting, so the lazy match cannot cross into a
    // sibling arm and be satisfied by that arm's exit 1.
    const pkgArm = guard.run!.match(/if \[ "\$PKG_VERSION" != "\$VERSION" \]; then\n([^]*?)\nfi\n/);
    expect(pkgArm, 'PKG_VERSION mismatch arm missing').not.toBeNull();
    expect(pkgArm![1]).toContain('exit 1');
    const majorArm = guard.run!.match(/if \[ "\$MAJOR" != "0" \]; then\n([^]*?)\nfi\n/);
    expect(majorArm, 'MAJOR != 0 arm missing').not.toBeNull();
    expect(majorArm![1]).toContain('exit 1');
    // The 0.* case arm is the third, independent spelling of the same fence.
    // The default arm is the LAST arm of the guard block, so the lazy match
    // below has no later exit 1 to borrow.
    expect(guard.run).toContain('0.*)');
    expect(guard.run).toMatch(/\*\)\n[^]*?\bexit 1\n/);

    const steps = publish.steps;
    const guardIndex = steps.indexOf(guard);
    // Exact pin on purpose: any flag added to npm publish (e.g. --provenance)
    // must be a deliberate test edit, not a silent drift of what ships.
    // Staged, never a direct publish: the version waits for a maintainer's 2FA
    // approval, the one step a stolen GitHub credential cannot take.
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
    // Static pins say the arms LOOK right; this runs the extracted block the
    // way the runner would, against a stub package.json.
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

    // Each refusal must exit non-zero AND emit the ::error:: workflow command —
    // that distinguishes the guard REFUSING from the block merely crashing
    // non-zero (e.g. a missing command under set -eu). The command is captured
    // from stdout+stderr combined: `echo "::error::…"` writes to STDOUT (GitHub
    // reads workflow commands there), while an incidental crash — bash's own
    // "command not found" — lands on stderr with no ::error:: anywhere.
    // A v1.0.0 release with everything else consistent MUST be refused.
    const v1 = runGuard({ tag: 'v1.0.0', major: '1', pkgVersion: '1.0.0' });
    expect(v1.status).not.toBe(0);
    expect(v1.output).toContain('::error::');
    // A package.json that disagrees with the tag MUST be refused even at 0.x.
    const mismatch = runGuard({ tag: 'v0.28.0', major: '0', pkgVersion: '0.27.0' });
    expect(mismatch.status).not.toBe(0);
    expect(mismatch.output).toContain('::error::');
    // The legitimate case — matching 0.x tag/package, major 0 — passes.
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
   * CHANGELOG.md must stay in the shape release-please's own Changelog updater
   * can splice into. MEASURED on go-to-k/cdkd#2503, the first real release PR
   * after the switch: the released entries came out ordered 0.285.13, 0.285.14,
   * 0.285.12 — every release filed one section too low, compounding because the
   * updater lands on the same wrong spot every time.
   *
   * MECHANISM: release-please's updaters/changelog.js finds its insertion point
   * with `content.search(/\n###? v?[0-9[]/s)` and splices the new entry IN
   * FRONT of the match. The leading `\n` is load-bearing — a file that BEGINS
   * with a version header never matches its own top entry, so the search lands
   * on the SECOND one. This repo carried a compounding second cause: the regex
   * only accepts `##` / `###`, and the top entry here was an H1
   * (`# [0.27.0]` — semantic-release used H1 for minor/major bumps, 27 of
   * them), which the regex cannot see at all.
   *
   * Both are fixed by NORMALIZING THE FILE, not by patching a tool: a
   * `# Changelog` title block (release-please's own `header()`) puts a newline
   * ahead of the first version header, and every version header is the H2 form
   * release-please emits. The two cases below fence the OUTCOME and the SHAPE
   * respectively — the outcome case would also catch a third, unknown cause.
   */
  it('release-please splices the next entry at the TOP of CHANGELOG.md', () => {
    const changelog = readFileSync(url('../CHANGELOG.md'), 'utf8');
    // Exactly the expressions the updater uses, so this test cannot drift from
    // the behavior it fences. PROVENANCE: the splice pattern is a literal copy
    // of release-please's DEFAULT_VERSION_HEADER_REGEX
    // (src/updaters/changelog.ts:22 at v17.3.0:
    // `const DEFAULT_VERSION_HEADER_REGEX = '\n###? v?[0-9[]';`), and the
    // version was read from the ACTION TAG'S OWN LOCKFILE — at
    // googleapis/release-please-action@5c625bf (v4.4.1), the sha this repo
    // pins in .github/workflows/release.yml, package.json declares
    // `release-please: ^17.3.0` and package-lock.json resolves
    // node_modules/release-please to 17.3.0. NOT from a locally installed
    // copy: `npx release-please@17` today installs 17.11.x, which carries the
    // SAME constant and so looks like confirmation while pinning the wrong
    // version. The pin assertion below fences THAT the action is pinned, not
    // to WHICH sha, so an action bump could move the regex under this literal
    // with nothing going red: RE-CHECK this pattern against the new tag's
    // lockfile whenever that sha is bumped.
    const spliceAt = changelog.search(/\n###? v?[0-9[]/s);
    const firstHeaderAt = changelog.search(/^#{1,3} v?[0-9[]/m);
    expect(spliceAt, 'the updater finds no version header to splice in front of').toBeGreaterThan(
      -1
    );
    expect(firstHeaderAt, 'CHANGELOG.md carries no version header at all').toBeGreaterThan(-1);
    // The match INCLUDES the preceding newline, hence the +1: the splice must
    // land on the newest entry, not one section below it.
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
    // Floor so the case cannot pass vacuously on an empty or truncated file.
    // MEASURED 381 H2 version headers at the normalization (354 already H2 +
    // 27 converted from H1), and the floor sits AT that measurement rather
    // than far under it: a floor far under its subject fences only total
    // disappearance, which is the weakness go-to-k/cdkd#2504's review found in
    // the sibling copy (100 against a measured 878 — an 88% collapse passed).
    // At-measurement is safe here BECAUSE the count only ever grows: every
    // release appends one header, so this can only red when entries are
    // REMOVED, which is a deliberate act that must re-measure this number in
    // the same commit. It is a FLOOR, never an equality pin
    // (`toBeGreaterThanOrEqual(381)` is the same bound as
    // `toBeGreaterThan(380)`); an equality would red on the next release.
    const h2Versions = changelog.match(/^## v?[0-9[].*$/gm) ?? [];
    expect(h2Versions.length, 'CHANGELOG.md version headers were read').toBeGreaterThanOrEqual(381);
  });
});
