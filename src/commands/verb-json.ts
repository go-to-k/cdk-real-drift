// With --json, stdout is exactly one JSON array ([] on early failure); all other output goes to
// stderr.

export interface RecordJson {
  stack: string;
  recorded: number;
  wrote: boolean;
  refused?: boolean;
  // Not named `baseline`: check's JSON uses that key for a boolean.
  baselinePath?: string;
  error?: string;
}

export interface IgnoreJson {
  stack: string;
  added: number;
  wrote: boolean;
  refused?: boolean;
  config?: string;
  error?: string;
}

export interface RevertJson {
  stack: string;
  reverted: number;
  failed: number;
  aborted: boolean;
  exit: number;
  plannedOps?: number;
  plannedResources?: number;
  refusedReason?: string;
  error?: string;
}

export function stackLabel(stackName: string, region: string | undefined): string {
  return region ? `${stackName} (${region})` : stackName;
}

export function emitJsonArray(reports: readonly unknown[]): void {
  console.log(JSON.stringify(reports, null, 2));
}
