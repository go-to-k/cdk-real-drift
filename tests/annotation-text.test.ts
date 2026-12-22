import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import {
  foldAnnotationText,
  foldAnnotationRuns,
  LINE_BREAKING_CHARS,
} from '../scripts/annotation-text.ts';
import {
  formatAnnotation,
  formatFoundRow,
  findNonEnglishLines,
} from '../scripts/check-pr-non-english-text.ts';
import { fencedQuote } from '../scripts/check-gh-body-english.ts';

// Use String.fromCharCode: `vp fmt` rewrites `\u2028` escapes into invisible literal characters.
const CR = String.fromCharCode(0x0d);
const LF = String.fromCharCode(0x0a);
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);
const NEL = String.fromCharCode(0x85);
const VT = String.fromCharCode(0x0b);
const FF = String.fromCharCode(0x0c);
const NUL = String.fromCharCode(0x00);
const TAB = String.fromCharCode(0x09);

describe('foldAnnotationText', () => {
  it.each([
    ['CR', CR],
    ['LF', LF],
    ['U+2028 line separator', LS],
    ['U+2029 paragraph separator', PS],
    ['U+0085 next line', NEL],
    ['vertical tab', VT],
    ['form feed', FF],
  ])('folds %s', (_label, ch) => {
    expect(foldAnnotationText(`a${ch}b`)).toBe('a b');
  });

  it('folds every occurrence, not just the first', () => {
    expect(foldAnnotationText(`a${CR}b${LF}c`)).toBe('a b c');
  });

  it('folds to a SPACE rather than deleting', () => {
    expect(foldAnnotationText(`one${CR}two`)).toBe('one two');
  });

  it('folds correctly even when the shared regex carries state', () => {
    LINE_BREAKING_CHARS.lastIndex = 5;
    expect(foldAnnotationText(`a${LF}b`)).toBe('a b');
    LINE_BREAKING_CHARS.lastIndex = 0;
  });

  it('leaves C0 bytes that cannot break a line alone', () => {
    expect(foldAnnotationText(`a${NUL}b`)).toBe(`a${NUL}b`);
    expect(foldAnnotationText(`a${TAB}b`)).toBe(`a${TAB}b`);
  });
});

describe('foldAnnotationRuns', () => {
  it('collapses a RUN of breaks to exactly one space', () => {
    expect(foldAnnotationRuns(`a${CR}${LF}b`)).toBe('a b');
  });

  it('leaves runs it did NOT create alone', () => {
    expect(foldAnnotationRuns('    const x = 1;  // a')).toBe('    const x = 1;  // a');
  });
});

describe('no echo in either checker can emit a forged workflow command', () => {
  // Split on lone CR too, as the Actions runner does; `/\r?\n/` would miss it.
  const forgesLine = (text: string) => text.split(/[\r\n]/).length > 1;

  it('the control: an unfolded string DOES forge a second line starting a command', () => {
    const raw = `x${CR}::stop-commands::y`;
    expect(forgesLine(raw)).toBe(true);
    expect(
      raw
        .split(/[\r\n]/)[1]!
        .trimStart()
        .startsWith('::')
    ).toBe(true);
  });

  it('check-pr-non-english-text: a CR in the file LINE stays on one row', () => {
    const offender = { file: 'src/foo.ts', line: 1, text: `x${CR}::stop-commands::y` };
    expect(forgesLine(formatAnnotation(offender))).toBe(false);
    expect(forgesLine(formatFoundRow(offender))).toBe(false);
  });

  it('check-pr-non-english-text: a CR in the FILE PATH stays on one row', () => {
    const offender = { file: `src/a${CR}::stop-commands::x`, line: 1, text: 'ascii' };
    expect(forgesLine(formatAnnotation(offender))).toBe(false);
    expect(forgesLine(formatFoundRow(offender))).toBe(false);
  });

  it('findNonEnglishLines folds at CONSTRUCTION, so every future echo is safe', () => {
    const jp = String.fromCodePoint(0x3042);
    const hit = findNonEnglishLines(`${jp}${LS}::stop-commands::x`)[0];
    expect(hit).toBeDefined();
    expect(hit!.text).not.toContain(LS);
  });

  it('the `Found:` row carries a NON-WHITESPACE prefix, not only an indent', () => {
    const row = formatFoundRow({ file: '::error file=x,line=1::y', line: 1, text: 'ascii' });
    expect(row.trimStart().startsWith('- ')).toBe(true);
  });

  it('check-gh-body-english: fencedQuote folds a multi-line payload to one line', () => {
    expect(fencedQuote(`a${LF}b${LF}c`).split('\n')).toHaveLength(3);
  });

  it('check-gh-body-english: the fence is longer than the longest backtick run', () => {
    const quoted = fencedQuote('a ```` b');
    const fence = quoted.split('\n')[0]!;
    expect(fence.length).toBeGreaterThan(4);
    expect(/^`+$/.test(fence)).toBe(true);
  });
});

describe('the rule reaches every emitter in this family', () => {
  it('every script that writes a `::` annotation imports the shared fold', () => {
    const dir = join(import.meta.dirname, '..', 'scripts');
    const matched: string[] = [];
    const offenders: string[] = [];
    for (const f of readdirSync(dir)) {
      if (!f.endsWith('.ts') || f === 'annotation-text.ts') continue;
      const src = readFileSync(join(dir, f), 'utf8');
      if (!/['"`]::(error|warning|notice)/.test(src)) continue;
      matched.push(f);
      if (!src.includes("from './annotation-text.ts'")) offenders.push(f);
    }
    expect(
      matched.length,
      'no script matched the annotation-emitter filter — the spelling it keys on changed'
    ).toBeGreaterThanOrEqual(1);
    expect(
      offenders,
      `these scripts emit a workflow-command annotation without importing the shared ` +
        `fold from scripts/annotation-text.ts: ${offenders.join(', ')}`
    ).toEqual([]);
  });
});
