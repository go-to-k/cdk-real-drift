import { describe, expect, it } from 'vite-plus/test';
import { baselineValueMatches } from '../src/baseline/baseline-file.js';
import { sortUnorderedObjectArray } from '../src/normalize/noise.js';
import { canonicalizeForCompare } from '../src/normalize/pipeline.js';

describe('#767 baselineValueMatches reflexivity for reordered object arrays', () => {
  it('(reflexive) identity-keyed array where identity order != canonical-JSON order', () => {
    const v = [
      { A: 1, Name: 'n2' },
      { Name: 'n1', Z: 2 },
    ];
    expect(baselineValueMatches(v, v)).toBe(true);
  });

  it('(reflexive) identity-less object array (raw baseline vs canon-JSON-reordered live)', () => {
    const raw = [{ Zeta: 1 }, { Alpha: 2 }];
    const live = sortUnorderedObjectArray(canonicalizeForCompare(raw));
    expect(JSON.stringify(live)).not.toBe(JSON.stringify(canonicalizeForCompare(raw)));
    expect(baselineValueMatches(raw, live)).toBe(true);
    expect(baselineValueMatches(raw, raw)).toBe(true);
  });

  it('(reflexive) nested object array inside an object still converges', () => {
    const rules = [
      { Effect: 'Deny', SortKey: 'z' },
      { SortKey: 'a', Effect: 'Allow' },
    ];
    const v = { Rules: rules };
    const live = { Rules: sortUnorderedObjectArray(canonicalizeForCompare(rules)) };
    expect(baselineValueMatches(v, v)).toBe(true);
    expect(baselineValueMatches(v, live)).toBe(true);
  });

  it('(reflexive) deeply nested object array (array of objects holding arrays)', () => {
    const v = [
      { Group: 'g2', Items: [{ B: 2 }, { A: 1 }] },
      { Group: 'g1', Items: [{ D: 4 }, { C: 3 }] },
    ];
    expect(baselineValueMatches(v, v)).toBe(true);
  });

  it('(negative) a changed element value still returns false', () => {
    const recorded = [{ Zeta: 1 }, { Alpha: 2 }];
    const changed = [{ Zeta: 1 }, { Alpha: 999 }];
    expect(baselineValueMatches(recorded, changed)).toBe(false);
  });

  it('(negative) a changed identity-keyed element still returns false', () => {
    const recorded = [
      { Name: 'n1', Value: 'a' },
      { Name: 'n2', Value: 'b' },
    ];
    const changed = [
      { Name: 'n1', Value: 'a' },
      { Name: 'n2', Value: 'CHANGED' },
    ];
    expect(baselineValueMatches(recorded, changed)).toBe(false);
  });

  it('(negative) an added element still returns false', () => {
    const recorded = [{ Zeta: 1 }, { Alpha: 2 }];
    const changed = [{ Zeta: 1 }, { Alpha: 2 }, { Extra: 3 }];
    expect(baselineValueMatches(recorded, changed)).toBe(false);
  });
});
