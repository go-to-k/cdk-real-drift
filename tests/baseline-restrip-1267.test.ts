import { describe, expect, it } from 'vite-plus/test';
import { baselineValueMatches } from '../src/baseline/baseline-file.js';

describe('#1267 baselineValueMatches preserves free-form-map ancestry (managed-named user keys not stripped)', () => {
  it('(FN) detects an out-of-band change to a UserPoolTags user key colliding with a managed name', () => {
    const recorded = { CreatedBy: 'alice', Team: 'platform' };
    const live = { CreatedBy: 'mallory', Team: 'platform' };
    expect(baselineValueMatches(recorded, live, 'AWS::Cognito::UserPool', 'UserPoolTags')).toBe(
      false
    );
  });

  it('(FN) detects an out-of-band change to a Lambda Environment.Variables user key', () => {
    const recorded = { OwnerId: '111', LOG_LEVEL: 'info' };
    const live = { OwnerId: '222', LOG_LEVEL: 'info' };
    expect(
      baselineValueMatches(recorded, live, 'AWS::Lambda::Function', 'Environment.Variables')
    ).toBe(false);
  });

  it('(FN) detects an out-of-band ADD of a managed-named user key under a free-form map', () => {
    const recorded = { Team: 'platform' };
    const live = { Team: 'platform', UpdatedAt: 'someone-set-this' };
    expect(baselineValueMatches(recorded, live, 'AWS::Cognito::UserPool', 'UserPoolTags')).toBe(
      false
    );
  });

  it('(FN) detects an out-of-band REMOVE of a managed-named user key under a free-form map', () => {
    const recorded = { CreatedBy: 'alice', Team: 'platform' };
    const live = { Team: 'platform' };
    expect(baselineValueMatches(recorded, live, 'AWS::Cognito::UserPool', 'UserPoolTags')).toBe(
      false
    );
  });

  it('an UNCHANGED free-form-map fragment still compares equal (reflexive, no false drift)', () => {
    const v = { CreatedBy: 'alice', Team: 'platform', UpdatedAt: '2024-01-01' };
    expect(baselineValueMatches(v, v, 'AWS::Cognito::UserPool', 'UserPoolTags')).toBe(true);
  });

  it('(#766/#1205 preserved) a managed field at a NON-free-form path is still stripped', () => {
    const recordedOldShape = {
      Runtime: 'nodejs20.x',
      LastModified: '2024-01-01T00:00:00Z',
      RevisionId: 'abc-123',
    };
    const liveStripped = { Runtime: 'nodejs20.x' };
    expect(
      baselineValueMatches(recordedOldShape, liveStripped, 'AWS::Lambda::Function', 'Runtime')
    ).toBe(true);
  });

  it('(#766/#1205 preserved) a managed field is still stripped when NO path is passed', () => {
    const recordedOldShape = { Runtime: 'nodejs20.x', LastModified: '2024-01-01T00:00:00Z' };
    const liveStripped = { Runtime: 'nodejs20.x' };
    expect(baselineValueMatches(recordedOldShape, liveStripped, 'AWS::Lambda::Function')).toBe(
      true
    );
  });
});
