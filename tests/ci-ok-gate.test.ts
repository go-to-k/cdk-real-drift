import { readFileSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const CI_YML = join(repoRoot, '.github', 'workflows', 'ci.yml');
const RELEASE_YML = join(repoRoot, '.github', 'workflows', 'release.yml');

const GATE_JOB = 'ci-ok';
const GATE_STEP = 'every upstream job succeeded or was skipped';
const STALE_JOB = 'release-pr-not-stale';
const ENGLISH_JOB = 'english-only';
/**
 * Pinned verbatim: `ci-ok` accepts `skipped`, so another condition could skip the check and stay
 * green.
 */
const ENGLISH_JOB_IF = "github.event_name == 'pull_request'";
const STALE_STEP = 'release-please-owned files on main must be ancestors of this branch';
const CHANGELOG = 'CHANGELOG.md';
const MANIFEST = '.release-please-manifest.json';

interface CiWorkflow {
  on?: Record<
    string,
    { paths?: unknown; 'paths-ignore'?: unknown; branches?: unknown; types?: unknown } | null
  >;
  jobs: Record<
    string,
    {
      if?: string;
      needs?: string[];
      env?: Record<string, string>;
      permissions?: unknown;
      'continue-on-error'?: unknown;
      steps?: {
        name?: string;
        uses?: string;
        run?: string;
        if?: string;
        env?: Record<string, string>;
        'continue-on-error'?: unknown;
        with?: Record<string, unknown>;
      }[];
    }
  >;
}

function workflow(): CiWorkflow {
  return parseYaml(readFileSync(CI_YML, 'utf8')) as CiWorkflow;
}

function runBody(jobId: string, stepName: string): string {
  const step = workflow().jobs[jobId]?.steps?.find((s) => s.name === stepName);
  expect(
    step?.run,
    `the step \`${stepName}\` is gone from job \`${jobId}\` in .github/workflows/ci.yml. ` +
      `If it was renamed, update this extractor; if it was REMOVED, restore it — this ` +
      `suite then attests to nothing.`
  ).toBeTruthy();
  return step?.run as string;
}

/**
 * Keep an exact allow-list: predicate exemptions (`failure()`, "some step is unconditional") let a
 * job skip its work yet pass.
 */
const ALLOWED_STEP_CONDITIONS: { job: string; step: string; if: string }[] = [
  {
    job: 'check-build-test',
    step: 'Dump Node diagnostic reports (on failure)',
    if: 'failure()',
  },
];

function isAllowedStepCondition(job: string, step: string | undefined, cond: string): boolean {
  return ALLOWED_STEP_CONDITIONS.some(
    (a) => a.job === job && a.step === step && a.if === cond.trim()
  );
}

function bashStatus(
  script: string,
  env: Record<string, string>,
  cwd?: string
): { status: number; output: string } {
  try {
    const output = execFileSync('bash', ['-c', script], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: 'pipe',
    });
    return { status: 0, output };
  } catch (error) {
    const e = error as { status?: number; stdout?: string; stderr?: string };
    return { status: e.status ?? 1, output: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
}

describe('ci-ok — the single required status check', () => {
  it('gates every other job in the workflow', () => {
    const jobs = workflow().jobs;
    const names = Object.keys(jobs);
    expect(
      names.length,
      'ci.yml has fewer jobs than when this fence was written — re-read it before lowering this floor.'
    ).toBeGreaterThanOrEqual(5);

    const gated = new Set(jobs[GATE_JOB]?.needs ?? []);
    const ungated = names.filter((n) => n !== GATE_JOB && !gated.has(n));
    expect(
      ungated,
      `these ci.yml jobs are not in ci-ok's \`needs:\`, so they are outside the merge gate ` +
        `and can be red while the required check is green: ${ungated.join(', ')}. Add them ` +
        `to \`needs:\` and bump EXPECTED_UPSTREAM.`
    ).toEqual([]);

    const phantom = [...gated].filter((n) => !names.includes(n));
    expect(phantom, `ci-ok \`needs:\` names jobs that do not exist: ${phantom.join(', ')}`).toEqual(
      []
    );
  });

  it('runs even when an upstream job failed', () => {
    expect(workflow().jobs[GATE_JOB]?.if).toBe('always()');
  });

  it('declares the upstream count its shell checks against', () => {
    const job = workflow().jobs[GATE_JOB];
    expect(job?.env?.['EXPECTED_UPSTREAM']).toBe(String(job?.needs?.length ?? -1));
  });

  it('takes the results through env, not as inlined expression text', () => {
    expect(runBody(GATE_JOB, GATE_STEP)).not.toContain('${{');
    expect(workflow().jobs[GATE_JOB]?.env?.['RESULTS']).toContain('join(needs.*.result');
  });

  it('lets the shell exit status decide the job', () => {
    for (const jobId of [GATE_JOB, STALE_JOB]) {
      const job = workflow().jobs[jobId];
      const stepName = jobId === GATE_JOB ? GATE_STEP : STALE_STEP;
      const step = job?.steps?.find((s) => s.name === stepName);
      expect(step?.['continue-on-error'] ?? false, `${jobId} step`).toBe(false);
      expect(step?.if, `${jobId} step`).toBeUndefined();
      expect(job?.['continue-on-error'] ?? false, `${jobId} job`).toBe(false);
    }
  });

  it('keeps every gated job unconditional and failing', () => {
    const jobs = workflow().jobs;
    // `english-only` stays out: membership would allow any job or step `if:`; its one job `if:` is
    // pinned separately.
    const ALLOWED_CONDITIONAL = new Set([GATE_JOB, STALE_JOB]);
    const offenders: string[] = [];
    for (const [name, j] of Object.entries(jobs)) {
      if (
        j.if !== undefined &&
        !ALLOWED_CONDITIONAL.has(name) &&
        !(name === ENGLISH_JOB && j.if.trim() === ENGLISH_JOB_IF)
      ) {
        offenders.push(`${name} (job if:)`);
      }
      if ((j['continue-on-error'] ?? false) !== false) {
        offenders.push(`${name} (job continue-on-error)`);
      }
      for (const s of j.steps ?? []) {
        const label = s.name ?? s.run?.split('\n')[0] ?? '<step>';
        if (
          s.if !== undefined &&
          !ALLOWED_CONDITIONAL.has(name) &&
          !isAllowedStepCondition(name, s.name, s.if)
        ) {
          offenders.push(`${name} > ${label} (step if: ${s.if.trim()})`);
        }
        // Not exempted by ALLOWED_CONDITIONAL: step `continue-on-error` makes a failed step's job
        // report `success`.
        if ((s['continue-on-error'] ?? false) !== false) {
          offenders.push(`${name} > ${label} (step continue-on-error)`);
        }
      }
    }
    expect(
      offenders,
      `these ci.yml jobs can report a verdict ci-ok counts without earning it: ` +
        `${offenders.join(', ')}. ci-ok accepts a SKIPPED upstream and cannot tell a ` +
        `continue-on-error success from a real one, so any of these makes the gate green ` +
        `over a CI that ran nothing.`
    ).toEqual([]);
  });

  it('carries no stale step-condition exemption', () => {
    const jobs = workflow().jobs;
    const stale = ALLOWED_STEP_CONDITIONS.filter((a) => {
      const step = jobs[a.job]?.steps?.find((s) => s.name === a.step);
      return step?.if?.trim() !== a.if;
    }).map((a) => `${a.job} > ${a.step}`);
    expect(
      stale,
      `these step-condition exemptions no longer match anything in ci.yml: ${stale.join(', ')}. ` +
        'Remove the entry — an exemption for a step that is gone reads as permission for the shape.'
    ).toEqual([]);
  });

  it('pins the least privilege each new job was given', () => {
    expect(workflow().jobs[GATE_JOB]?.permissions).toEqual({});
    expect(workflow().jobs[STALE_JOB]?.permissions).toEqual({ contents: 'read' });
    expect(workflow().jobs[ENGLISH_JOB]?.permissions).toEqual({ contents: 'read' });
  });

  it('takes the English-only checker from the base on a fork PR', () => {
    const checkout = workflow().jobs[ENGLISH_JOB]?.steps?.find((s) =>
      (s.uses ?? '').startsWith('actions/checkout@')
    );
    const ref = String(checkout?.with?.['ref'] ?? '');
    expect(ref, 'the checkout must choose its ref by fork-ness').toContain(
      'head.repo.full_name == github.repository'
    );
    expect(ref).toContain('head.sha');
    expect(ref).toContain('base.sha');
    expect(checkout?.with?.['fetch-depth']).toBe(0);
  });

  it('never interpolates PR-controlled text into a shell command', () => {
    const job = workflow().jobs[ENGLISH_JOB];
    const runSteps = (job?.steps ?? []).filter((s) => s.run !== undefined);
    expect(runSteps.length).toBeGreaterThanOrEqual(2);
    for (const step of runSteps) {
      expect(step.run, `${step.name} inlines an expression`).not.toContain('${{');
    }
  });

  it('carries exactly the one job condition it is allowed', () => {
    expect(workflow().jobs[ENGLISH_JOB]?.if?.trim()).toBe(ENGLISH_JOB_IF);
  });

  it('runs on every PR, so ci-ok can be a required check at all', () => {
    const pr = workflow().on?.['pull_request'];
    expect(pr, 'ci.yml no longer triggers on `pull_request`').not.toBeUndefined();
    expect(pr?.paths).toBeUndefined();
    expect(pr?.['paths-ignore']).toBeUndefined();
    expect(pr?.types).toBeUndefined();
    expect(pr?.branches).toEqual(['main']);
  });

  describe('the extracted step', () => {
    const run = (results: string) =>
      bashStatus(runBody(GATE_JOB, GATE_STEP), { RESULTS: results, EXPECTED_UPSTREAM: '3' }).status;

    it('passes when every upstream job succeeded', () => {
      expect(run('success success success')).toBe(0);
    });

    it('passes when an upstream job was skipped', () => {
      expect(run('success skipped success')).toBe(0);
    });

    it('fails on a failed upstream job', () => {
      expect(run('success failure success')).not.toBe(0);
    });

    it('fails on a cancelled upstream job', () => {
      expect(run('success cancelled success')).not.toBe(0);
    });

    it('fails when the results render empty', () => {
      expect(run('')).not.toBe(0);
    });

    it('fails when fewer results arrive than the needs list declares', () => {
      expect(run('success success')).not.toBe(0);
    });
  });
});

describe('release-pr-not-stale', () => {
  let scratch: string;
  let cloneSeq = 0;

  interface Fixture {
    remote: string;
    tip: string;
    base: string;
  }

  function git(cwd: string, ...args: string[]): string {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: '/dev/null',
        GIT_CONFIG_SYSTEM: '/dev/null',
        GIT_AUTHOR_NAME: 't',
        GIT_AUTHOR_EMAIL: 't@example.invalid',
        GIT_COMMITTER_NAME: 't',
        GIT_COMMITTER_EMAIL: 't@example.invalid',
      },
    }).trim();
  }

  function commit(repo: string, file: string, body: string, subject: string): string {
    writeFileSync(join(repo, file), body);
    git(repo, 'add', file);
    git(repo, 'commit', '-q', '-m', subject);
    return git(repo, 'rev-parse', 'HEAD');
  }

  function makeRemote(name: string, lastFile: string, seedManifest = true): Fixture {
    const origin = join(scratch, `${name}-origin`);
    mkdirSync(origin);
    git(origin, 'init', '-q', '-b', 'main');
    writeFileSync(join(origin, CHANGELOG), '# Changelog\n\n## 0.1.0\n');
    if (seedManifest) writeFileSync(join(origin, MANIFEST), '{ ".": "0.1.0" }\n');
    git(origin, 'add', '.');
    git(origin, 'commit', '-q', '-m', 'chore(release): 0.1.0');
    const base = commit(origin, 'src.txt', 'work\n', 'feat: something');
    const tip =
      lastFile === CHANGELOG
        ? commit(
            origin,
            CHANGELOG,
            '# Changelog\n\n## 0.1.0 (normalized)\n',
            'chore(docs): normalize'
          )
        : commit(origin, MANIFEST, '{ ".": "0.1.0-edited" }\n', 'chore: hand-edit the manifest');

    const remote = join(scratch, `${name}-remote.git`);
    execFileSync('git', ['clone', '-q', '--bare', origin, remote], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    });
    return { remote, tip, base };
  }

  function releaseBranchAt(fixture: Fixture, at: string): string {
    const wt = join(scratch, `wt-${cloneSeq++}`);
    execFileSync('git', ['clone', '-q', fixture.remote, wt], {
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
    });
    git(wt, 'checkout', '-q', '-b', 'release-please--branches--main', at);
    commit(wt, 'RELEASE_NOTE.txt', 'release-please commit\n', 'chore(release): 0.1.1');
    return wt;
  }

  const guard = (cwd: string) =>
    bashStatus(
      runBody(STALE_JOB, STALE_STEP),
      { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
      cwd
    );

  let changelogFixture: Fixture;
  let manifestFixture: Fixture;
  let noManifestFixture: Fixture;

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'cdkrd-release-stale-'));
    changelogFixture = makeRemote('changelog', CHANGELOG);
    manifestFixture = makeRemote('manifest', MANIFEST);
    noManifestFixture = makeRemote('nomanifest', CHANGELOG, false);
  });

  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  describe('the checkout the guard depends on', () => {
    it('takes the PR HEAD, not the default merge ref', () => {
      const checkout = workflow().jobs[STALE_JOB]?.steps?.find((s) =>
        (s.uses ?? '').startsWith('actions/checkout@')
      );
      expect(checkout, `job \`${STALE_JOB}\` no longer checks anything out`).toBeTruthy();
      expect(checkout?.with?.['ref']).toBe('${{ github.event.pull_request.head.sha }}');
    });

    it('fetches the full history the ancestry test needs', () => {
      const checkout = workflow().jobs[STALE_JOB]?.steps?.find((s) =>
        (s.uses ?? '').startsWith('actions/checkout@')
      );
      expect(checkout?.with?.['fetch-depth']).toBe(0);
    });
  });

  describe('each owned file separately', () => {
    it('passes on a release branch cut from current main', () => {
      const { status, output } = guard(releaseBranchAt(changelogFixture, 'origin/main'));
      expect(status).toBe(0);
      expect(output).not.toContain('::error::');
    });

    it('fails when main moved CHANGELOG.md after the branch was cut', () => {
      const { status, output } = guard(releaseBranchAt(changelogFixture, changelogFixture.base));
      expect(status).not.toBe(0);
      expect(output).toContain(CHANGELOG);
      expect(output).toContain(changelogFixture.tip);
      expect(output).toContain('re-run release.yml');
      expect(output).not.toContain(`${MANIFEST} was last changed`);
    });

    it('fails when main moved the manifest after the branch was cut', () => {
      const { status, output } = guard(releaseBranchAt(manifestFixture, manifestFixture.base));
      expect(status).not.toBe(0);
      expect(output).toContain(MANIFEST);
      expect(output).toContain(manifestFixture.tip);
      expect(output).not.toContain(`${CHANGELOG} was last changed`);
    });

    it('fails closed when an owned file has no history on main', () => {
      const { status, output } = guard(releaseBranchAt(noManifestFixture, 'origin/main'));
      expect(status).not.toBe(0);
      expect(output).toContain('cannot evaluate staleness');
      expect(output).toContain(MANIFEST);
      expect(output).not.toContain(`${CHANGELOG} has no commit history`);
    });
  });

  describe('the job stays wired to the thing it guards', () => {
    it('checks exactly the files release-please owns', () => {
      const m = /^for f in (.+); do$/m.exec(runBody(STALE_JOB, STALE_STEP));
      expect(m, "the guard's `for f in ...; do` loop is gone").not.toBeNull();
      expect((m as RegExpExecArray)[1]!.trim().split(/\s+/).sort()).toEqual(
        [CHANGELOG, MANIFEST].sort()
      );
    });

    it('is guarded by the branch prefix release-please actually produces', () => {
      expect(workflow().jobs[STALE_JOB]?.if).toBe(
        "startsWith(github.head_ref, 'release-please--')"
      );
      // A release-please major can change the release branch prefix, so a major pin bump must
      // force a re-check; patch bumps must not.
      const pin = /googleapis\/release-please-action@[0-9a-f]{40} # v(\d+)/.exec(
        readFileSync(RELEASE_YML, 'utf8')
      );
      expect(pin, 'release.yml no longer SHA-pins googleapis/release-please-action').not.toBeNull();
      expect(
        (pin as RegExpExecArray)[1],
        'release-please was bumped to a new MAJOR. Its release branch prefix is a property ' +
          `of that major — re-verify that a release PR's head still starts with ` +
          "'release-please--' before updating this expectation."
      ).toBe('5');
    });
  });
});
