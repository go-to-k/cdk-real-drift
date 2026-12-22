import { spinner } from '@clack/prompts';
import { setGatherActive } from '../interrupt.js';

export async function gatherWithProgress<T>(
  show: boolean,
  label: string,
  run: () => Promise<T>
): Promise<T> {
  if (!show) return run();
  const s = spinner();
  // @clack's spinner turns Ctrl-C/ESC into process.exit(0); this flag lets the interrupt guard
  // rewrite it to 130.
  setGatherActive(true);
  s.start(`${label}: reading live AWS state & computing drift…`);
  try {
    const gathered = await run();
    s.stop(`${label}: live state read`);
    return gathered;
  } catch (e) {
    s.error(`${label}: read failed`);
    throw e;
  } finally {
    setGatherActive(false);
  }
}

export function positionPrefix(idx: number, total: number): string {
  return total > 1 ? `[${idx + 1}/${total}] ` : '';
}

export function progressLabel(
  idx: number,
  total: number,
  stackName: string,
  region: string
): string {
  return `${positionPrefix(idx, total)}${stackName} (${region})`;
}

export function stackCountAnnouncement(stackNames: string[]): string | null {
  if (stackNames.length <= 1) return null;
  return `note: checking ${stackNames.length} stack(s): ${stackNames.join(', ')}`;
}
