import { describe, expect, it, vi } from 'vite-plus/test';
import { drain } from '../src/exit.js';

interface FakeStream {
  writableLength: number;
  writableEnded: boolean;
  write: (chunk: string, cb: () => void) => void;
}

describe('drain (#866 — flush before exit)', () => {
  it('resolves WITHOUT writing when nothing is buffered', async () => {
    const write = vi.fn();
    const s: FakeStream = { writableLength: 0, writableEnded: false, write };
    await drain(s as unknown as NodeJS.WriteStream);
    expect(write).not.toHaveBeenCalled();
  });

  it('resolves WITHOUT writing when the stream is already ended', async () => {
    const write = vi.fn();
    const s: FakeStream = { writableLength: 999, writableEnded: true, write };
    await drain(s as unknown as NodeJS.WriteStream);
    expect(write).not.toHaveBeenCalled();
  });

  it('waits for the flush callback before resolving when data is buffered', async () => {
    let flush: (() => void) | undefined;
    const write = vi.fn((_chunk: string, cb: () => void) => {
      flush = cb;
    });
    const s: FakeStream = { writableLength: 70_000, writableEnded: false, write };

    let resolved = false;
    const p = drain(s as unknown as NodeJS.WriteStream).then(() => {
      resolved = true;
    });

    await Promise.resolve();
    expect(write).toHaveBeenCalledOnce();
    expect(write.mock.calls[0]![0]).toBe('');
    expect(resolved).toBe(false);

    flush!();
    await p;
    expect(resolved).toBe(true);
  });
});
