// A hint only annotates; it must never fold or re-tier a finding.
import type { Finding } from '../types.js';

const APP_SIGNALS_HINT =
  'looks like CloudWatch Application Signals / Lambda Insights auto-instrumentation — ' +
  'typically enabled at the account/region level (a CloudWatch setting), not a per-resource ' +
  'edit; declare it in CDK to make it intent, or record/ignore to accept it';

const INSIGHTS_LAYER = /:layer:LambdaInsightsExtension(-Arm64)?:/;

const INSIGHTS_POLICY =
  /(AWSLambdaTracerAccessExecutionRole|CloudWatchLambdaInsightsExecutionRolePolicy)/;

function strings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v)) return v.flatMap(strings);
  return [];
}

export function findingHint(f: Finding): string | undefined {
  if (f.resourceType === 'AWS::Lambda::Function' && /(^|\.)Layers(\[|$)/.test(f.path)) {
    if (strings(f.actual).some((s) => INSIGHTS_LAYER.test(s))) return APP_SIGNALS_HINT;
  }
  if (f.resourceType === 'AWS::IAM::Role' && /(^|\.)ManagedPolicyArns(\[|$)/.test(f.path)) {
    const declared = new Set(strings(f.desired));
    const liveOnly = strings(f.actual).filter((s) => !declared.has(s));
    if (liveOnly.some((s) => INSIGHTS_POLICY.test(s))) return APP_SIGNALS_HINT;
  }
  return undefined;
}

export function annotateHints(findings: Finding[]): Finding[] {
  return findings.map((f) => {
    if (f.hint !== undefined) return f;
    const hint = findingHint(f);
    return hint === undefined ? f : { ...f, hint };
  });
}
