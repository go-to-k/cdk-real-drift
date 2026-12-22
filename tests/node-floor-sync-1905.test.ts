import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { describe, expect, it } from 'vite-plus/test';

/** FLOOR must stay a literal: deriving it from a checked surface would hide that surface moving. */

const FLOOR = '22.12.0';
const FLOOR_MAJOR = Number(FLOOR.split('.')[0]);
function shortOf(floor: string): string {
  const [major, minor] = floor.split('.');
  return minor === '0' ? major! : `${major}.${minor}`;
}
const FLOOR_SHORT = shortOf(FLOOR);
const OLDEST_EVER_SHIPPED_MAJOR = 18;
/**
 * Matrix enumerations ("Node 20 / 22") are deliberately unmatched: legitimate measurement notes
 * read alike.
 */
function oldFloorSpellings(majors: ReadonlyArray<number>): ReadonlyArray<RegExp> {
  return majors.flatMap((m) => {
    // `\s+` between tokens because the docs hard-wrap mid-sentence.
    const v = String.raw`v?${m}(?:\.\d+)*(?:\.x)?(?:\s+LTS)?`;
    return [
      String.raw`Node(?:\.js)?\s+${v}\s+(?:or|and)\s+(?:later|higher|newer|up)`,
      String.raw`Node(?:\.js)?\s+${v}\+`,
      String.raw`Node\s+${v}\s+runtime`,
      String.raw`Node\s+${v}\s+\(the\s+(?:runtime|exact\s+floor)`,
      String.raw`v${m}(?:\.\d+)*(?:\.x)?\x60?\s+or\s+(?:later|higher|newer|up)`,
      // Anchored to Node/engines so `Docker >= 20.10` passes; `(?!\d)` stops `>=20` matching
      // `>=200`.
      String.raw`(?:Node(?:\.js)?\**|engines)[\s\S]{0,40}>=\s?${v}(?!\d)`,
    ].map((src) => new RegExp(src));
  });
}
const OLD_FLOOR_SPELLINGS = oldFloorSpellings(
  Array.from(
    { length: FLOOR_MAJOR - OLDEST_EVER_SHIPPED_MAJOR },
    (_, i) => OLDEST_EVER_SHIPPED_MAJOR + i
  )
);
const README_FLOOR_STATEMENT = new RegExp(
  String.raw`Requires\s+Node\.js\s+${FLOOR_SHORT.replace('.', String.raw`\.`)}\s+or\s+later`
);

const here = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(here, '..');

describe('the published Node.js floor is one value across every surface (#1905)', () => {
  it('the derived spellings are non-vacuous', () => {
    expect(Number.isInteger(FLOOR_MAJOR)).toBe(true);
    expect(FLOOR_MAJOR).toBeGreaterThan(OLDEST_EVER_SHIPPED_MAJOR);
    expect(OLD_FLOOR_SPELLINGS.length).toBeGreaterThan(0);
    expect(shortOf('22.12.0')).toBe('22.12');
    expect(shortOf('24.0.0')).toBe('24');
  });

  it('the retired-spelling generator fires on floor claims and not on notes about a version', () => {
    const patterns = oldFloorSpellings([20]);
    const fires = (text: string): boolean => patterns.some((p) => p.test(text));
    for (const claim of [
      'Node.js 20 or later',
      'Node 20+',
      'Node.js 20.19 and later',
      'Node.js 20.x or later',
      'Node.js v20 or later',
      'Node 20 LTS or later',
      'Node.js 20 or newer',
      'Node 20 or up',
      'Node.js 20+',
      'runs on v20.x or later',
      'must report `v20.19.0` or higher',
      'with a Node 20 runtime target',
      'on Node 20.19 (the exact floor) and 24',
      'engines >= 20.0.0',
      'engines\n  declares `>=20`',
    ]) {
      expect(fires(claim), `"${claim}" is a floor claim and must fire`).toBe(true);
    }
    for (const note of [
      'Node.js 20 is past end of life',
      'Node 20 or earlier is past end of life and no longer supported',
      'On Node 20 / 22 the runtime swallows it silently',
      'measured >= 2026-09-14',
      'across >= 200 fixtures',
      'the nodejs20.x Lambda runtime',
      'Docker >= 20.10 for --add-host',
    ]) {
      expect(fires(note), `"${note}" claims no floor and must not fire`).toBe(false);
    }
  });

  it('the retired-spelling generator would catch the CURRENT README sentence at the next bump', () => {
    const sentence =
      readFileSync(join(REPO_ROOT, 'README.md'), 'utf8').match(README_FLOOR_STATEMENT)?.[0] ?? '';
    expect(sentence, 'README.md has no floor sentence to probe').not.toBe('');
    expect(
      oldFloorSpellings([FLOOR_MAJOR]).some((p) => p.test(sentence)),
      `"${sentence}" would survive the next bump`
    ).toBe(true);
  });

  it('package.json engines.node states the floor', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as {
      engines?: { node?: string };
    };
    expect(pkg.engines?.node).toBe(`>=${FLOOR}`);
  });

  it("vite.config.ts carries exactly one pack target, and it is the floor's major", () => {
    const src = readFileSync(join(REPO_ROOT, 'vite.config.ts'), 'utf8');
    const targets = [...src.matchAll(/target:\s*'node(\d+)'/g)].map((m) => Number(m[1]));
    expect(targets).toHaveLength(1);
    expect(targets[0]).toBe(FLOOR_MAJOR);
  });

  it('the runtime-compat CI matrix smokes the EXACT floor first, the dev pin too, and nothing older', () => {
    const ci = parseYaml(
      readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')
    ) as {
      jobs: Record<string, { strategy?: { matrix?: { 'node-version'?: unknown } } }>;
    };
    const rows = ci.jobs['runtime-compat']?.strategy?.matrix?.['node-version'];
    expect(Array.isArray(rows)).toBe(true);
    // Matrix rows must be quoted strings: unquoted 22.10 parses as the float 22.1.
    for (const row of rows as unknown[]) {
      expect(typeof row, `non-string matrix row ${String(row)}`).toBe('string');
      expect(row as string).toMatch(/^\d+(\.\d+)?$/);
    }
    const versions = rows as string[];
    // The first row must be major.minor: a bare major resolves to the newest release, not the
    // floor.
    expect(versions[0]).toBe(FLOOR_SHORT);
    const majors = versions.map((v) => Number(v.split('.')[0]));
    expect(Math.min(...majors)).toBe(FLOOR_MAJOR);
    expect(majors.every((m) => m >= FLOOR_MAJOR)).toBe(true);
    const devPinMajor = Number(
      readFileSync(join(REPO_ROOT, '.node-version'), 'utf8').trim().split('.')[0]
    );
    expect(majors).toContain(devPinMajor);
  });

  it('the ci-ok comment names the expanded matrix job by the floor row and no other', () => {
    const ci = readFileSync(join(REPO_ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
    expect(ci).toContain(`runtime-compat (${FLOOR_SHORT})`);
    const escaped = FLOOR_SHORT.replace('.', String.raw`\.`);
    expect(ci).not.toMatch(new RegExp(String.raw`runtime-compat \((?!${escaped}\))[\d.]+\)`));
  });

  it('README and CONTRIBUTING state the floor and no older one', () => {
    const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
    const contributing = readFileSync(join(REPO_ROOT, 'CONTRIBUTING.md'), 'utf8');
    for (const [name, text] of [
      ['README.md', readme],
      ['CONTRIBUTING.md', contributing],
    ] as const) {
      for (const stale of OLD_FLOOR_SPELLINGS) {
        expect(text, `${name} still says ${stale}`).not.toMatch(stale);
      }
    }
    expect(readme).toMatch(README_FLOOR_STATEMENT);
  });
});
