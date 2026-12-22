import { isCancel, Prompt } from '@clack/core';
import { S_BAR, S_BAR_END, S_BAR_START } from '@clack/prompts';
import { isManagedPolicyAttachmentMember, isUnrevertableNested } from '../revert/plan.js';
import type { Finding } from '../types.js';
import { style } from '../report/style.js';

export type FindingAction = 'record' | 'ignore' | 'revert' | 'skip';

export function applicableActions(finding: Finding): FindingAction[] {
  if (finding.tier === 'undeclared')
    return isUnrevertableNested(finding) && !isManagedPolicyAttachmentMember(finding)
      ? ['record', 'ignore']
      : ['record', 'ignore', 'revert'];
  if (finding.tier === 'added')
    // Don't offer record on modelReadFailed: it is silently dropped.
    return finding.modelReadFailed ? ['ignore', 'revert'] : ['record', 'ignore', 'revert'];
  if (finding.tier === 'declared') return ['revert', 'ignore'];
  return [];
}

export function cycleAction(current: FindingAction, applicable: FindingAction[]): FindingAction {
  const ring: FindingAction[] = [...applicable, 'skip'];
  const i = ring.indexOf(current);
  return ring[(i + 1) % ring.length] ?? 'skip';
}

export function setVisibleToAction(
  rows: { applicable: FindingAction[] }[],
  actions: FindingAction[],
  visible: number[],
  action: FindingAction
): FindingAction[] {
  const vis = new Set(visible);
  return rows.map((r, i) => {
    if (!vis.has(i)) return actions[i] ?? 'skip';
    return action === 'skip' || r.applicable.includes(action) ? action : 'skip';
  });
}

export function filterRows(rows: { label: string }[], filter: string): number[] {
  const all = rows.map((_, i) => i);
  const f = filter.trim().toLowerCase();
  if (!f) return all;
  return all.filter((i) => (rows[i]?.label ?? '').toLowerCase().includes(f));
}

const CHIP_WIDTH = 6;

function center(s: string, width: number): string {
  if (s.length >= width) return s;
  const total = width - s.length;
  const left = Math.floor(total / 2);
  return `${' '.repeat(left)}${s}${' '.repeat(total - left)}`;
}

export function actionChip(action: FindingAction): string {
  return `[ ${center(action, CHIP_WIDTH)} ]`;
}

export function actionPickerHint(): string {
  return 'type = filter · ↑↓ = move · space = cycle · → = all (filtered) · ⌫ = clear · enter = apply · esc = back';
}

export function groupByAction<T>(
  items: T[],
  actions: FindingAction[]
): { record: T[]; ignore: T[]; revert: T[] } {
  const g: { record: T[]; ignore: T[]; revert: T[] } = { record: [], ignore: [], revert: [] };
  items.forEach((item, i) => {
    const a = actions[i];
    if (a === 'record' || a === 'ignore' || a === 'revert') g[a].push(item);
  });
  return g;
}

export function summarizeChoices(actions: FindingAction[]): string {
  const n = (a: FindingAction): number => actions.filter((x) => x === a).length;
  const parts = (['record', 'ignore', 'revert'] as const)
    .filter((a) => n(a) > 0)
    .map((a) => `${n(a)} ${a}`);
  return parts.length > 0 ? parts.join(' · ') : 'nothing selected';
}

export function formatActionRow(label: string, action: FindingAction, active: boolean): string {
  const pointer = active ? '❯' : ' ';
  const chip = actionChip(action);
  const cell = `${pointer} ${chip}  ${label}`;
  if (active) return style.cursor(cell);
  if (action === 'skip') return `${pointer} ${style.infoTier(chip)}  ${style.infoTier(label)}`;
  const paint = action === 'revert' ? style.drift : style.ok;
  return `${pointer} ${paint(chip)}  ${label}`;
}

export interface PickerRow {
  label: string;
  applicable: FindingAction[];
}

export function renderPickerFrame(
  message: string,
  rows: PickerRow[],
  actions: FindingAction[],
  cursor: number,
  done: boolean,
  filter = '',
  visible?: number[]
): string {
  if (done) return `${S_BAR_START}  ${message}\n${S_BAR}  ${summarizeChoices(actions)}`;
  const vis = visible ?? rows.map((_, i) => i);
  const header = `${S_BAR_START}  ${message}\n${S_BAR}  ${style.note(actionPickerHint())}`;
  const filterLine =
    filter.trim().length > 0
      ? `${S_BAR}  ${style.cursor(`filter: ${filter}`)}${style.note(` (${vis.length} match${vis.length === 1 ? '' : 'es'})`)}`
      : undefined;
  const body =
    vis.length === 0
      ? `${S_BAR}  ${style.note(`(no rows match "${filter.trim()}" — ⌫ to clear)`)}`
      : vis
          .map(
            (origIdx, vi) =>
              `${S_BAR}  ${formatActionRow(rows[origIdx]?.label ?? '', actions[origIdx] ?? 'skip', vi === cursor)}`
          )
          .join('\n');
  return [header, filterLine, body, S_BAR_END].filter((l) => l !== undefined).join('\n');
}

export async function actionPicker(
  message: string,
  rows: PickerRow[]
): Promise<FindingAction[] | undefined> {
  const actions: FindingAction[] = rows.map(() => 'skip');
  let cursor = 0;
  let filter = '';
  const prompt = new Prompt<FindingAction[]>(
    {
      render() {
        return renderPickerFrame(
          message,
          rows,
          actions,
          cursor,
          this.state === 'submit' || this.state === 'cancel',
          filter,
          filterRows(rows, filter)
        );
      },
    },
    false
  );
  prompt.value = actions;
  prompt.on('key', (char, info) => {
    const name = info?.name;
    const visible = filterRows(rows, filter);
    const focused = visible[cursor];
    if (name === 'up') {
      if (visible.length > 0) cursor = (cursor - 1 + visible.length) % visible.length;
    } else if (name === 'down') {
      if (visible.length > 0) cursor = (cursor + 1) % visible.length;
    } else if (name === 'space') {
      if (focused !== undefined) {
        actions[focused] = cycleAction(actions[focused] ?? 'skip', rows[focused]?.applicable ?? []);
        prompt.value = [...actions];
      }
    } else if (name === 'right') {
      if (focused !== undefined) {
        const next = setVisibleToAction(rows, actions, visible, actions[focused] ?? 'skip');
        for (let i = 0; i < actions.length; i++) actions[i] = next[i] ?? 'skip';
        prompt.value = [...actions];
      }
    } else if (name === 'backspace' || name === 'delete') {
      if (filter.length > 0) {
        filter = filter.slice(0, -1);
        cursor = 0;
      }
    } else if (
      typeof char === 'string' &&
      char.length === 1 &&
      char >= ' ' &&
      char !== ' ' &&
      !info?.ctrl &&
      !info?.meta
    ) {
      filter += char;
      cursor = 0;
    }
  });
  const result = await prompt.prompt();
  if (isCancel(result)) return undefined;
  return [...actions];
}
