/**
 * Text echoed in Actions output is attacker-controlled: a forged line break lets `::` start a
 * workflow command.
 */

export const LINE_BREAKING_CHARS = /[\r\n\u2028\u2029\u0085\v\f]/g;

export function foldAnnotationText(text: string): string {
  return text.replace(LINE_BREAKING_CHARS, ' ');
}

/**
 * Don't replace with fold + space collapse: that also re-indents code whose spaces the fold never
 * created.
 */
export function foldAnnotationRuns(text: string): string {
  return text.replace(new RegExp(`(?:${LINE_BREAKING_CHARS.source})+`, 'g'), ' ');
}
