// @clack/core's spinner calls process.exit(0) on Ctrl-C/Escape and swallows signals and stray
// errors.

let gatherActive = false;

export function setGatherActive(active: boolean): void {
  gatherActive = active;
}

export function isGatherActive(): boolean {
  return gatherActive;
}

export function interruptExitCode(code: number | undefined, active: boolean): number {
  return active && (code === undefined || code === 0) ? 130 : (code ?? 0);
}

let installed = false;

export function installInterruptGuard(): void {
  if (installed) return;
  installed = true;
  const realExit = process.exit.bind(process) as (code?: number) => never;
  (process as unknown as { exit: (code?: number) => never }).exit = (code?: number): never =>
    realExit(interruptExitCode(code, gatherActive));
  const onSignal = (code: number) => (): never => {
    process.stderr.write('\x1B[?25h');
    return realExit(code);
  };
  process.on('SIGINT', onSignal(130));
  process.on('SIGTERM', onSignal(143));
  // Stray errors must exit 2: Node's default 1 means "drift found", and @clack's spinner swallows
  // them.
  const onFatal =
    (kind: string) =>
    (err: unknown): void => {
      process.stderr.write('\x1B[?25h');
      const detail = err instanceof Error ? (err.stack ?? err.message) : String(err);
      console.error(`error: ${kind}: ${detail}`);
      realExit(2);
    };
  process.on('unhandledRejection', onFatal('unhandled rejection'));
  process.on('uncaughtException', onFatal('uncaught exception'));
}
