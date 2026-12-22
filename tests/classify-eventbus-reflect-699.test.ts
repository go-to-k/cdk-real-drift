import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const busSchema: SchemaInfo = {
  readOnly: new Set(['Arn']),
  writeOnly: new Set(['EventSourceName']),
  createOnly: new Set(['Name']),
  readOnlyPaths: ['Arn'],
  writeOnlyPaths: ['EventSourceName'],
  createOnlyPaths: ['Name'],
  defaults: {},
  defaultPaths: {},
};

const busResource: DesiredResource = {
  logicalId: 'BusEA82B648',
  resourceType: 'AWS::Events::EventBus',
  physicalId: 'CdkrdIntegBusABC',
  declared: {
    Name: 'CdkrdIntegBusABC',
  },
};

const siblingStatement = {
  Sid: 'AllowSelfPutEvents',
  Effect: 'Allow',
  Principal: { AWS: ['111111111111'] },
  Action: ['events:PutEvents'],
  Resource: ['arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC'],
};
const outOfBandStatement = {
  Sid: 'RogueCrossAccount',
  Effect: 'Allow',
  Principal: { AWS: ['999999999999'] },
  Action: ['events:PutEvents'],
  Resource: ['arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC'],
};

const policyPaths = (findings: Finding[], tier: string) =>
  findings.filter((f) => f.tier === tier && f.path.startsWith('Policy'));

const siblingEventBusPolicies: Record<string, unknown[]> = {
  CdkrdIntegBusABC: [siblingStatement],
};

describe('#699 EventBus reflects sibling EventBusPolicy resource policy', () => {
  it('(1) a bus whose live Policy holds ONLY sibling-owned statements → folds (no drift)', () => {
    const live: Record<string, unknown> = {
      Name: 'CdkrdIntegBusABC',
      Arn: 'arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC',
      Policy: { Version: '2012-10-17', Statement: [siblingStatement] },
    };
    const findings = classifyResource(busResource, live, busSchema, { siblingEventBusPolicies });
    expect(findings.some((f) => f.path.startsWith('Policy'))).toBe(false);
    expect(policyPaths(findings, 'undeclared')).toEqual([]);
    expect(policyPaths(findings, 'declared')).toEqual([]);
  });

  it('(2) an inline-declared Policy is still compared (fail-open, not dropped)', () => {
    const declaredInline: DesiredResource = {
      ...busResource,
      declared: {
        Name: 'CdkrdIntegBusABC',
        Policy: { Version: '2012-10-17', Statement: [siblingStatement] },
      },
    };
    const live: Record<string, unknown> = {
      Name: 'CdkrdIntegBusABC',
      Arn: 'arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC',
      Policy: {
        Version: '2012-10-17',
        Statement: [siblingStatement, outOfBandStatement],
      },
    };
    const findings = classifyResource(declaredInline, live, busSchema);
    const drift = findings.filter(
      (f) => (f.tier === 'declared' || f.tier === 'undeclared') && f.path.startsWith('Policy')
    );
    expect(drift.length).toBeGreaterThan(0);
  });

  it('(3) an out-of-band statement (no matching sibling) still surfaces', () => {
    const live: Record<string, unknown> = {
      Name: 'CdkrdIntegBusABC',
      Arn: 'arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC',
      Policy: { Version: '2012-10-17', Statement: [outOfBandStatement] },
    };
    const findings = classifyResource(busResource, live, busSchema, { siblingEventBusPolicies });
    expect(findings.some((f) => f.path.startsWith('Policy'))).toBe(true);
  });

  it('(4) sibling-owned + out-of-band → only the out-of-band surfaces', () => {
    const live: Record<string, unknown> = {
      Name: 'CdkrdIntegBusABC',
      Arn: 'arn:aws:events:us-east-1:111111111111:event-bus/CdkrdIntegBusABC',
      Policy: { Version: '2012-10-17', Statement: [siblingStatement, outOfBandStatement] },
    };
    const findings = classifyResource(busResource, live, busSchema, { siblingEventBusPolicies });
    const surfaced = findings.filter(
      (f) => (f.tier === 'undeclared' || f.tier === 'declared') && f.path.startsWith('Policy')
    );
    expect(surfaced.length).toBeGreaterThan(0);
    expect(surfaced.some((f) => JSON.stringify(f).includes('RogueCrossAccount'))).toBe(true);
    expect(surfaced.some((f) => JSON.stringify(f).includes('AllowSelfPutEvents'))).toBe(false);
  });
});
