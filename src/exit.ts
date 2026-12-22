// Must never reject: an EPIPE from an early-closed reader would mask the real exit code.
export function drain(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    if (stream.writableLength === 0 || stream.writableEnded) {
      resolve();
      return;
    }
    stream.write('', () => resolve());
  });
}

// A bare process.exit() truncates piped stdout/stderr beyond the OS pipe buffer (~64 KiB).
export async function flushAndExit(code: number): Promise<never> {
  await Promise.all([drain(process.stdout), drain(process.stderr)]);
  process.exit(code);
}
