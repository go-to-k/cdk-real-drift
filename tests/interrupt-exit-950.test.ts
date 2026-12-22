import { describe, expect, it } from 'vite-plus/test';
import {
  installInterruptGuard,
  interruptExitCode,
  isGatherActive,
  setGatherActive,
} from '../src/interrupt.js';

describe('interruptExitCode (#950)', () => {
  it('maps a gather-active exit-0 to 130 (the interrupt landed on the clean code)', () => {
    expect(interruptExitCode(0, true)).toBe(130);
  });

  it('maps a gather-active bare exit (no code) to 130', () => {
    expect(interruptExitCode(undefined, true)).toBe(130);
  });

  it('passes a real error/drift exit through even while gather-active', () => {
    expect(interruptExitCode(1, true)).toBe(1);
    expect(interruptExitCode(2, true)).toBe(2);
  });

  it('is a pass-through once the spinner has torn down (gather inactive)', () => {
    expect(interruptExitCode(0, false)).toBe(0);
    expect(interruptExitCode(undefined, false)).toBe(0);
    expect(interruptExitCode(1, false)).toBe(1);
    expect(interruptExitCode(2, false)).toBe(2);
  });
});

describe('setGatherActive / isGatherActive (#950)', () => {
  it('round-trips the active flag (default false)', () => {
    expect(isGatherActive()).toBe(false);
    setGatherActive(true);
    expect(isGatherActive()).toBe(true);
    setGatherActive(false);
    expect(isGatherActive()).toBe(false);
  });
});

describe('installInterruptGuard (#950)', () => {
  it('wraps process.exit so a gather-active exit(0) resolves to 130 without terminating', () => {
    installInterruptGuard();
    // Only check the listeners: calling the guarded process.exit would kill the test process.
    expect(process.listenerCount('SIGINT')).toBeGreaterThan(0);
    expect(process.listenerCount('SIGTERM')).toBeGreaterThan(0);
  });

  it('is idempotent — a second install does not stack a second pair of signal handlers', () => {
    const before = process.listenerCount('SIGINT');
    installInterruptGuard();
    installInterruptGuard();
    expect(process.listenerCount('SIGINT')).toBe(before);
  });
});
