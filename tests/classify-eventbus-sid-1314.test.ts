import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const schema: SchemaInfo = {
  readOnly: new Set(),
  writeOnly: new Set(['Action', 'Condition', 'Principal']),
  createOnly: new Set(['EventBusName', 'StatementId']),
  readOnlyPaths: [],
  writeOnlyPaths: ['Action', 'Condition', 'Principal'],
  createOnlyPaths: ['EventBusName', 'StatementId'],
  defaults: {},
  defaultPaths: {},
};

const stmt = {
  Effect: 'Allow',
  Principal: { AWS: 'arn:aws:iam::111111111111:root' },
  Action: 'events:PutEvents',
  Resource: 'arn:aws:events:us-east-1:111111111111:event-bus/mybus',
};

const res: DesiredResource = {
  logicalId: 'BusPolicy',
  resourceType: 'AWS::Events::EventBusPolicy',
  physicalId: 'mybus|AllowPartner',
  declared: {
    EventBusName: 'mybus',
    StatementId: 'AllowPartner',
    Statement: stmt,
  },
};

const sidFindings = (fs: Finding[]) => fs.filter((f) => f.path === 'Statement[0].Sid');

describe('#1314 EventBusPolicy live Statement Sid == declared StatementId', () => {
  it('folds Statement[n].Sid to atDefault when it equals the declared StatementId', () => {
    const live = {
      EventBusName: 'mybus',
      StatementId: 'AllowPartner',
      Statement: { ...stmt, Sid: 'AllowPartner' },
    };
    const f = classifyResource(res, live, schema);
    const sid = sidFindings(f);
    expect(sid).toHaveLength(1);
    expect(sid[0]?.tier).toBe('atDefault');
    expect(f.filter((x) => x.tier === 'undeclared')).toHaveLength(0);
  });

  it('surfaces Statement[n].Sid as undeclared when it DIFFERS from the declared StatementId (detection preserved)', () => {
    const live = {
      EventBusName: 'mybus',
      StatementId: 'AllowPartner',
      Statement: { ...stmt, Sid: 'OutOfBandSwap' },
    };
    const f = classifyResource(res, live, schema);
    const sid = sidFindings(f);
    expect(sid).toHaveLength(1);
    expect(sid[0]?.tier).toBe('undeclared');
    expect(sid[0]?.actual).toBe('OutOfBandSwap');
  });
});
