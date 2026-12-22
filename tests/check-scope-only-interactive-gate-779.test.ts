import { describe, expect, it } from 'vite-plus/test';
import { shouldOfferInteractiveResolve } from '../src/commands/check.js';
import type { CommonArgs } from '../src/cli-args.js';

type GateArgs = Pick<
  CommonArgs,
  'json' | 'showAll' | 'preDeploy' | 'fail' | 'yes' | 'declaredOnly' | 'undeclaredOnly'
>;
const args = (over: Partial<GateArgs> = {}): GateArgs => ({
  json: false,
  showAll: false,
  preDeploy: false,
  fail: false,
  yes: false,
  declaredOnly: false,
  undeclaredOnly: false,
  ...over,
});

const establish = { code: 0, hasUnrecorded: false, hasBaseline: false, interactive: true };
const unrecorded = { code: 0, hasUnrecorded: true, hasBaseline: true, interactive: true };

describe('#779 shouldOfferInteractiveResolve gates the menu under a scope filter', () => {
  it('does NOT offer the establish/Record menu under --declared-only (the #779 fix)', () => {
    expect(shouldOfferInteractiveResolve(args({ declaredOnly: true }), establish)).toBe(false);
  });

  it('does NOT offer the establish/Record menu under --undeclared-only (the #779 twin)', () => {
    expect(shouldOfferInteractiveResolve(args({ undeclaredOnly: true }), establish)).toBe(false);
  });

  it('does NOT offer the menu under --declared-only even with unrecorded values present', () => {
    expect(shouldOfferInteractiveResolve(args({ declaredOnly: true }), unrecorded)).toBe(false);
  });

  it('does NOT offer the menu under --undeclared-only even with unrecorded values present', () => {
    expect(shouldOfferInteractiveResolve(args({ undeclaredOnly: true }), unrecorded)).toBe(false);
  });

  it('STILL offers the establish prompt for a plain check with no scope flag (no over-block)', () => {
    expect(shouldOfferInteractiveResolve(args(), establish)).toBe(true);
  });

  it('STILL offers the menu for a plain check with unrecorded values (no over-block)', () => {
    expect(shouldOfferInteractiveResolve(args(), unrecorded)).toBe(true);
  });
});
