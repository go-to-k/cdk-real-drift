// MultiSelectPrompt also moves the cursor on ←/→ before our handler, so pin it after a bulk
// change.
import { MultiSelectPrompt } from '@clack/core';
import {
  isCancel,
  S_BAR,
  S_BAR_END,
  S_BAR_START,
  S_CHECKBOX_INACTIVE,
  S_CHECKBOX_SELECTED,
} from '@clack/prompts';
import { style } from '../report/style.js';

export interface BulkOption {
  value: string;
  label: string;
  selected: boolean;
}

export function bulkSelectValues(options: { value: string }[], action: 'all' | 'none'): string[] {
  return action === 'all' ? options.map((o) => o.value) : [];
}

export function bulkSelectHint(): string {
  return 'space = toggle · → = all · ← = none · enter = confirm · esc = cancel';
}

type Opt = { value: string; label: string };

/**
 * clack's active/inactive checkbox glyphs are identical, so the pointer marks focus without
 * colour.
 */
export function formatRow(label: string, state: { active: boolean; selected: boolean }): string {
  const pointer = state.active ? '❯' : ' ';
  const box = state.selected ? S_CHECKBOX_SELECTED : S_CHECKBOX_INACTIVE;
  const cell = `${pointer} ${box} ${label}`;
  if (state.active) return style.cursor(cell);
  return state.selected ? `${pointer} ${style.ok(box)} ${style.ok(label)}` : cell;
}

export async function bulkMultiselect(
  message: string,
  options: BulkOption[]
): Promise<string[] | undefined> {
  const prompt = new MultiSelectPrompt<Opt>({
    options: options.map((o) => ({ value: o.value, label: o.label })),
    initialValues: options.filter((o) => o.selected).map((o) => o.value),
    required: false,
    render() {
      if (this.state === 'submit' || this.state === 'cancel') {
        return `${S_BAR_START}  ${message}\n${S_BAR}  ${(this.value ?? []).length} selected`;
      }
      const header = `${S_BAR_START}  ${message}\n${S_BAR}  ${style.note(bulkSelectHint())}`;
      const selected = new Set(this.value ?? []);
      const rows = this.options.map(
        (opt, i) =>
          `${S_BAR}  ${formatRow(opt.label, { active: i === this.cursor, selected: selected.has(opt.value) })}`
      );
      return `${header}\n${rows.join('\n')}\n${S_BAR_END}`;
    },
  });
  prompt.on('key', (_char, info) => {
    if (info?.name !== 'right' && info?.name !== 'left') return;
    prompt.value = bulkSelectValues(options, info.name === 'right' ? 'all' : 'none');
    prompt.cursor = 0;
  });
  const picked = await prompt.prompt();
  if (isCancel(picked)) return undefined;
  return (picked as string[] | undefined) ?? [];
}
