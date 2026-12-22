#!/usr/bin/env node
// Keep the type list in sync with `.github/workflows/pr-title-check.yml`.
export const PR_TITLE_TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
];

const PR_TITLE_RE = new RegExp(`^(?:${PR_TITLE_TYPES.join('|')})(?:\\([^)]+\\))?!?: .+`);

export function isValidPrTitle(title) {
  return PR_TITLE_RE.test(title);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const title = process.argv[2] ?? '';
  if (!isValidPrTitle(title)) {
    console.error(
      `::error::PR title must be a SINGLE conventional-commit type with an optional single scope, ` +
        `e.g. 'fix(revert): …'. Compound titles like 'fix(read)+fix(revert): …' are not allowed — ` +
        `pick one type and put the detail in the scope/subject. Got: ${title}`
    );
    process.exit(1);
  }
}
