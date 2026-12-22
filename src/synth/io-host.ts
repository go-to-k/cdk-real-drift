// Re-tags app stderr (E1002) and the validation report (E9600), which toolkit-lib emits at ERROR
// level and so prints red.
import { NonInteractiveIoHost } from '@aws-cdk/toolkit-lib';
import type { IoMessage } from '@aws-cdk/toolkit-lib';

type Level = IoMessage<unknown>['level'];

const APP_STDOUT = 'CDK_ASSEMBLY_I1001';
const APP_STDERR = 'CDK_ASSEMBLY_E1002';
const VALIDATION_REPORT = 'CDK_TOOLKIT_E9600';

const CONTEXT_FETCHING = 'CDK_ASSEMBLY_I0241';
const CONTEXT_WRITING = 'CDK_ASSEMBLY_I0042';

export type IoPlan =
  | { action: 'drop' }
  | { action: 'emit'; level: Level }
  | { action: 'note'; level: Level; text: string };

export function planIoMessage(msg: Pick<IoMessage<unknown>, 'code' | 'level'>): IoPlan {
  if (msg.code === APP_STDOUT || msg.code === APP_STDERR) return { action: 'emit', level: 'info' };
  if (msg.code === VALIDATION_REPORT) return { action: 'emit', level: 'warn' };
  if (msg.code === CONTEXT_FETCHING) {
    return {
      action: 'note',
      level: 'info',
      text: 'performing context lookups (Vpc.fromLookup, …)…',
    };
  }
  if (msg.code === CONTEXT_WRITING) {
    return {
      action: 'note',
      level: 'info',
      text: 'wrote cdk.context.json (cached context lookups)',
    };
  }
  if (msg.level === 'warn' || msg.level === 'error') return { action: 'emit', level: msg.level };
  return { action: 'drop' };
}

export class QuietIoHost extends NonInteractiveIoHost {
  constructor() {
    // isCI:false keeps all messages off stdout even when CI is set; stdout carries the `--json`
    // document.
    super({ isCI: false });
  }

  private readonly seenNotes = new Set<string>();

  override async notify(msg: IoMessage<unknown>): Promise<void> {
    const plan = planIoMessage(msg);
    if (plan.action === 'drop') return;
    if (plan.action === 'note') {
      if (this.seenNotes.has(plan.text)) return;
      this.seenNotes.add(plan.text);
      return super.notify({ ...msg, level: plan.level, message: `info: ${plan.text}` });
    }
    return super.notify(plan.level === msg.level ? msg : { ...msg, level: plan.level });
  }
}
