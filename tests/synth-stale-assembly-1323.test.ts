import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { ASSEMBLY_FRESHNESS_TOLERANCE_MS, assertAssemblyFresh } from '../src/synth/synth.js';

describe('assertAssemblyFresh (#1323)', () => {
  let dir: string;
  let manifest: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cdkrd-synth-1323-'));
    manifest = join(dir, 'manifest.json');
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const setMtime = (ms: number) => {
    const secs = ms / 1000;
    utimesSync(manifest, secs, secs);
  };

  it('throws when the manifest is STALE (mtime older than synthStart minus tolerance)', () => {
    writeFileSync(manifest, '{}');
    const synthStart = Date.now();
    setMtime(synthStart - 60_000);
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).toThrow(
      /did not produce a cloud assembly/
    );
  });

  it('does NOT throw when the manifest is FRESH (rewritten at/after synthStart)', () => {
    writeFileSync(manifest, '{}');
    const synthStart = Date.now();
    setMtime(synthStart + 500);
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).not.toThrow();
  });

  it('does NOT throw for a fast rewrite whose mtime is a touch BEFORE synthStart (tolerance)', () => {
    writeFileSync(manifest, '{}');
    const synthStart = Date.now();
    setMtime(synthStart - (ASSEMBLY_FRESHNESS_TOLERANCE_MS - 500));
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).not.toThrow();
  });

  it('throws just OUTSIDE the tolerance window (mtime older than synthStart minus tolerance)', () => {
    writeFileSync(manifest, '{}');
    const synthStart = Date.now();
    setMtime(synthStart - (ASSEMBLY_FRESHNESS_TOLERANCE_MS + 1000));
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).toThrow(
      /did not produce a cloud assembly/
    );
  });

  it('throws when the manifest does NOT exist at all (defensive)', () => {
    const synthStart = Date.now();
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).toThrow(
      /did not produce a cloud assembly/
    );
  });

  it('is a NO-OP on the DIRECTORY path (isDir=true) even for a stale/absent manifest', () => {
    const synthStart = Date.now();
    expect(() => assertAssemblyFresh(manifest, synthStart, true)).not.toThrow();
    writeFileSync(manifest, '{}');
    setMtime(synthStart - 60_000);
    expect(() => assertAssemblyFresh(manifest, synthStart, true)).not.toThrow();
  });

  it('includes the manifest path in the error message', () => {
    writeFileSync(manifest, '{}');
    const synthStart = Date.now();
    setMtime(synthStart - 60_000);
    expect(() => assertAssemblyFresh(manifest, synthStart, false)).toThrow(manifest);
  });
});
