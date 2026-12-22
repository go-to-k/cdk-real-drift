export const ASSUME_ROLE_PLACEHOLDERS = ['{account}', '{region}'] as const;

// IAM role ARN with optional path; path segments must be non-empty.
const ROLE_ARN_RE = /^arn:aws(?:-[a-z]+)*:iam::\d{12}:role\/(?:[\w+=,.@-]+\/)*[\w+=,.@-]+$/;

function substitute(template: string, account: string, region: string): string {
  return template.replaceAll('{account}', account).replaceAll('{region}', region);
}

export function validateAssumeRoleTemplate(template: string): void {
  const probe = substitute(template, '123456789012', 'us-east-1');
  const leftover = /\{[^}]*\}/.exec(probe);
  if (leftover) {
    throw new Error(
      `--assume-role: unknown placeholder "${leftover[0]}" in "${template}" — ` +
        `only ${ASSUME_ROLE_PLACEHOLDERS.join(' and ')} are supported`
    );
  }
  if (!ROLE_ARN_RE.test(probe)) {
    throw new Error(
      `--assume-role: "${template}" is not an IAM role ARN ` +
        `(expected arn:aws:iam::<account>:role/<name>; ${ASSUME_ROLE_PLACEHOLDERS.join(' / ')} placeholders allowed)`
    );
  }
}

export function isRoleArn(arn: string): boolean {
  return ROLE_ARN_RE.test(arn);
}

export function needsAccount(template: string): boolean {
  return template.includes('{account}');
}

export function resolveAssumeRoleArn(template: string, account: string, region: string): string {
  return substitute(template, account, region);
}
