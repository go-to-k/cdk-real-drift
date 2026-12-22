import { describe, expect, it } from 'vite-plus/test';
import { FREE_FORM_MAP_PARENTS, TAG_PROPERTY_NAMES } from '../src/normalize/cc-api-strip.js';
import { stripAwsTagsDeep } from '../src/normalize/noise.js';

describe('#1300 registry tag property names', () => {
  const NEW_NAMES = [
    'TieringConfigurationTags',
    'FrameworkTags',
    'ReportPlanTags',
    'PipelineTags',
    'AccessPointTags',
    'BotAliasTags',
    'HealthCheckTags',
    'TestBotAliasTags',
    'TestAliasTags',
  ];

  it('membership gate: every new name is in TAG_PROPERTY_NAMES (revert preservation + aws:* strip)', () => {
    for (const name of NEW_NAMES) {
      expect(TAG_PROPERTY_NAMES.has(name)).toBe(true);
    }
  });

  it('map-shaped names are also in FREE_FORM_MAP_PARENTS (name-strip exemption)', () => {
    expect(FREE_FORM_MAP_PARENTS.has('TieringConfigurationTags')).toBe(true);
    expect(FREE_FORM_MAP_PARENTS.has('TestAliasTags')).toBe(true);
  });

  it('map-shaped strip: aws:cloudformation:* keys are stripped, user keys survive', () => {
    const live = {
      TieringConfigurationTags: {
        'aws:cloudformation:stack-name': 'x',
        'aws:cloudformation:logical-id': 'y',
        UserKey: 'z',
      },
    };
    const stripped = stripAwsTagsDeep(live) as {
      TieringConfigurationTags: Record<string, unknown>;
    };
    expect(stripped.TieringConfigurationTags).toEqual({ UserKey: 'z' });
  });
});
