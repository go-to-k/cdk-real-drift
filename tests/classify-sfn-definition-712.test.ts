import { describe, expect, it } from 'vite-plus/test';
import { classifyResource } from '../src/diff/classify.js';
import type { DesiredResource, Finding, SchemaInfo } from '../src/types.js';

const sfnSchema: SchemaInfo = {
  readOnly: new Set(['Arn', 'Name', 'StateMachineRevisionId']),
  writeOnly: new Set(['Definition', 'DefinitionS3Location', 'DefinitionSubstitutions']),
  createOnly: new Set(['StateMachineName', 'StateMachineType']),
  readOnlyPaths: ['Arn', 'Name', 'StateMachineRevisionId'],
  writeOnlyPaths: ['Definition', 'DefinitionS3Location', 'DefinitionSubstitutions'],
  createOnlyPaths: ['StateMachineName', 'StateMachineType'],
  defaults: {},
  defaultPaths: {},
};

const tier = (fs: Finding[], t: string): string[] =>
  fs
    .filter((f) => f.tier === t)
    .map((f) => f.path)
    .sort();

const mk = (declared: Record<string, unknown>): DesiredResource => ({
  logicalId: 'Machine',
  resourceType: 'AWS::StepFunctions::StateMachine',
  physicalId: 'arn:aws:states:us-east-1:111111111111:stateMachine:m',
  declared,
});

const DEFINITION_OBJECT = {
  StartAt: 'Pass1',
  States: {
    Pass1: { Type: 'Pass', Result: { ok: true }, Next: 'Pass2' },
    Pass2: { Type: 'Pass', End: true },
  },
};

describe('#712 symptom A — object Definition mirrors the live DefinitionString', () => {
  it('folds DefinitionString atDefault when it parses structurally equal to the declared Definition object', () => {
    const res = mk({ Definition: DEFINITION_OBJECT, RoleArn: 'arn:aws:iam::111111111111:role/r' });
    const live = {
      DefinitionString:
        '{"StartAt":"Pass1","States":{"Pass1":{"Next":"Pass2","Result":{"ok":true},"Type":"Pass"},"Pass2":{"End":true,"Type":"Pass"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'atDefault')).toContain('DefinitionString');
    expect(tier(f, 'undeclared')).not.toContain('DefinitionString');
    expect(tier(f, 'readGap')).toContain('Definition');
  });

  it('surfaces DefinitionString as drift when the live definition diverges from the declared object (out-of-band change)', () => {
    const res = mk({ Definition: DEFINITION_OBJECT, RoleArn: 'arn:aws:iam::111111111111:role/r' });
    const live = {
      DefinitionString:
        '{"StartAt":"Pass1","States":{"Pass1":{"Next":"Pass2","Result":{"ok":true},"Type":"Pass"},"Pass2":{"Type":"Fail"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'atDefault')).not.toContain('DefinitionString');
    expect(tier(f, 'undeclared')).toContain('DefinitionString');
  });
});

describe('#712 symptom B — DefinitionSubstitutions resolved into the declared DefinitionString', () => {
  const DECLARED_WITH_TOKEN =
    '{"StartAt":"P","States":{"P":{"Type":"Pass","Result":{"v":"${greeting}"},"End":true}}}';

  it('does NOT report declared drift when the live substituted DefinitionString equals the resolved declared string', () => {
    const res = mk({
      DefinitionString: DECLARED_WITH_TOKEN,
      DefinitionSubstitutions: { greeting: 'hello-world' },
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"End":true,"Result":{"v":"hello-world"},"Type":"Pass"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).not.toContain('DefinitionString');
    expect(tier(f, 'readGap')).toContain('DefinitionSubstitutions');
    expect(tier(f, 'declared')).not.toContain('DefinitionSubstitutions');
  });

  it('still surfaces declared drift when the live definition diverges beyond the substitution (real change)', () => {
    const res = mk({
      DefinitionString: DECLARED_WITH_TOKEN,
      DefinitionSubstitutions: { greeting: 'hello-world' },
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"Type":"Wait","Seconds":5,"Result":{"v":"hello-world"},"End":true}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).toContain('DefinitionString');
  });

  it('reports declared drift when substitutions are absent — the literal ${token} vs substituted live still diverges (no false clean)', () => {
    const res = mk({
      DefinitionString: DECLARED_WITH_TOKEN,
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"End":true,"Result":{"v":"hello-world"},"Type":"Pass"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).toContain('DefinitionString');
  });
});

describe('GetTemplate non-ASCII mask inside a DefinitionString — readGap, not declared drift', () => {
  const LIVE_JP =
    '{"StartAt":"Check","States":{"Check":{"Type":"Choice","Choices":[{"Condition":"{% $ok %}","Next":"Done"}],"Default":"Bad"},"Bad":{"Type":"Fail","Cause":"入力された値 item.<type>.<size> の形式が正しくありません","Error":"InvalidFormat"},"Done":{"Type":"Pass","End":true}}}';
  const mask = (s: string): string => s.replace(/[^\x00-\x7f]/gu, '?');

  it('demotes to readGap when the declared definition differs from live ONLY at masked non-ASCII leaves', () => {
    const res = mk({
      DefinitionString: mask(LIVE_JP),
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = { DefinitionString: LIVE_JP, RoleArn: 'arn:aws:iam::111111111111:role/r' };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).not.toContain('DefinitionString');
    const gap = f.find((x) => x.tier === 'readGap' && x.path === 'DefinitionString');
    expect(gap?.note).toContain('masks non-ASCII');
  });

  it('demotes to readGap even when the live definition is re-serialized with a different key order (structural mask compare)', () => {
    const liveReordered = LIVE_JP.replace(
      '"Type":"Fail","Cause":"入力された値 item.<type>.<size> の形式が正しくありません","Error":"InvalidFormat"',
      '"Cause":"入力された値 item.<type>.<size> の形式が正しくありません","Error":"InvalidFormat","Type":"Fail"'
    );
    const res = mk({
      DefinitionString: mask(LIVE_JP),
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = { DefinitionString: liveReordered, RoleArn: 'arn:aws:iam::111111111111:role/r' };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).not.toContain('DefinitionString');
    expect(tier(f, 'readGap')).toContain('DefinitionString');
  });

  it('still reports declared drift when a genuine ASCII edit exists alongside the masks (fail-toward-reporting)', () => {
    const liveEdited = LIVE_JP.replace('"Error":"InvalidFormat"', '"Error":"SomethingElse"');
    const res = mk({
      DefinitionString: mask(LIVE_JP),
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = { DefinitionString: liveEdited, RoleArn: 'arn:aws:iam::111111111111:role/r' };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).toContain('DefinitionString');
    expect(tier(f, 'readGap')).not.toContain('DefinitionString');
  });

  it('does NOT demote a pure-ASCII genuine change even when the declared side contains a literal "?"', () => {
    const declared =
      '{"StartAt":"P","States":{"P":{"Type":"Fail","Cause":"expected item.<type>.<size>?","Error":"E"}}}';
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"Type":"Fail","Cause":"expected item.<type>.<size>!","Error":"E"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const res = mk({ DefinitionString: declared, RoleArn: 'arn:aws:iam::111111111111:role/r' });
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'declared')).toContain('DefinitionString');
  });
});

describe('#1301 — object Definition parity with the string form (non-ASCII mask + DefinitionSubstitutions)', () => {
  it('Case A: object Definition with non-ASCII leaves demotes to readGap at Definition, not undeclared DefinitionString', () => {
    const DEF_OBJECT_JP = {
      StartAt: 'Bad',
      States: {
        Bad: { Type: 'Fail', Cause: '入力された値が正しくありません', Error: 'InvalidFormat' },
      },
    };
    const mask = (v: unknown): unknown =>
      JSON.parse(JSON.stringify(v).replace(/[^\x00-\x7f]/gu, '?'));
    const res = mk({
      Definition: mask(DEF_OBJECT_JP),
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString: JSON.stringify(DEF_OBJECT_JP),
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'undeclared')).not.toContain('DefinitionString');
    const maskGap = f.find(
      (x) => x.tier === 'readGap' && x.path === 'Definition' && x.note?.includes('masks non-ASCII')
    );
    expect(maskGap).toBeDefined();
  });

  it('Case B: object Definition with a ${token} + DefinitionSubstitutions folds against the live substituted definition', () => {
    const DEF_OBJECT_TOKEN = {
      StartAt: 'P',
      States: { P: { Type: 'Pass', Result: { v: '${greeting}' }, End: true } },
    };
    const res = mk({
      Definition: DEF_OBJECT_TOKEN,
      DefinitionSubstitutions: { greeting: 'hello-world' },
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"End":true,"Result":{"v":"hello-world"},"Type":"Pass"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'atDefault')).toContain('DefinitionString');
    expect(tier(f, 'undeclared')).not.toContain('DefinitionString');
  });

  it('Control: a genuine ASCII-visible out-of-band edit to the object Definition still surfaces as undeclared', () => {
    const DEF_OBJECT_TOKEN = {
      StartAt: 'P',
      States: { P: { Type: 'Pass', Result: { v: '${greeting}' }, End: true } },
    };
    const res = mk({
      Definition: DEF_OBJECT_TOKEN,
      DefinitionSubstitutions: { greeting: 'hello-world' },
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    });
    const live = {
      DefinitionString:
        '{"StartAt":"P","States":{"P":{"End":true,"Result":{"v":"hello-world"},"Seconds":5,"Type":"Wait"}}}',
      RoleArn: 'arn:aws:iam::111111111111:role/r',
    };
    const f = classifyResource(res, live, sfnSchema);
    expect(tier(f, 'undeclared')).toContain('DefinitionString');
    expect(tier(f, 'atDefault')).not.toContain('DefinitionString');
    const maskGap = f.find(
      (x) => x.tier === 'readGap' && x.path === 'Definition' && x.note?.includes('masks non-ASCII')
    );
    expect(maskGap).toBeUndefined();
  });
});
