// Color only on a TTY without NO_COLOR; FORCE_COLOR is ignored on purpose because test runners set
// it.
import pc from 'picocolors';

export interface Style {
  header: (s: string) => string;
  resultLabel: (s: string) => string;
  driftTier: (s: string) => string;
  undeclaredTier: (s: string) => string;
  infoTier: (s: string) => string;
  note: (s: string) => string;
  clean: (s: string) => string;
  drift: (s: string) => string;
  desired: (s: string) => string;
  actual: (s: string) => string;
  ok: (s: string) => string;
  fail: (s: string) => string;
  cursor: (s: string) => string;
}

export function makeStyle(c: ReturnType<typeof pc.createColors>): Style {
  return {
    header: c.bold,
    resultLabel: c.bold,
    driftTier: (s) => c.bold(c.red(s)),
    undeclaredTier: (s) => c.bold(c.yellow(s)),
    infoTier: c.dim,
    // Keep notes in the terminal's default foreground, with no dim or fixed color, so they stay
    // legible on any theme.
    note: (s) => s,
    clean: (s) => c.bold(c.green(s)),
    drift: (s) => c.bold(c.red(s)),
    desired: c.green,
    actual: c.red,
    ok: c.green,
    fail: (s) => c.bold(c.red(s)),
    cursor: c.cyan,
  };
}

export const colorEnabled = process.stdout.isTTY === true && process.env['NO_COLOR'] === undefined;

export const style: Style = makeStyle(pc.createColors(colorEnabled));
