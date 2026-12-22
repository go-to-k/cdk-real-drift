import { describe, expect, it } from 'vite-plus/test';
import { changedRecordLabel, previewValue } from '../src/commands/stack-actions.js';

const LAMBDA = 'AWS::Lambda::Function';
const SECRET_PATH = 'Environment.Variables.API_TOKEN';

describe('#1302 record-picker changed-value preview is redacted + terminal-sanitized', () => {
  it('redacts a secret-bearing path so neither the recorded nor the live plaintext prints', () => {
    const recorded = 'OLD_SECRET_abcdef';
    const live = 'NEW_SECRET_ghijkl';
    const label = changedRecordLabel(
      { logicalId: 'Fn', path: SECRET_PATH, value: live, resourceType: LAMBDA },
      { hasRecorded: true, recordedValue: recorded }
    );
    expect(label).toContain('Fn.Environment.Variables.API_TOKEN');
    expect(label).not.toContain(recorded);
    expect(label).not.toContain(live);
    expect(label).toMatch(/<redacted:\d+ chars:[0-9a-f]+>/);

    const preview = previewValue(LAMBDA, SECRET_PATH, live);
    expect(preview).not.toContain(live);
    expect(preview).toMatch(/<redacted:\d+ chars:[0-9a-f]+>/);
  });

  it('sanitizes control chars (ESC + CR) out of a hostile live string value', () => {
    // Use a non-secret path: a secret one is masked before the raw string reaches the sanitizer.
    const hostile = 'plainvalue\x1b[2K\rspoof';
    const preview = previewValue('AWS::S3::Bucket', 'SomeProp', hostile);
    expect(preview).not.toContain('\x1b');
    expect(preview).not.toContain('\r');
    expect(preview).toContain('\\x1b');
    expect(preview).toContain('\\x0d');

    const label = changedRecordLabel(
      { logicalId: 'B', path: 'SomeProp', value: hostile, resourceType: 'AWS::S3::Bucket' },
      { hasRecorded: true, recordedValue: 'OLD' }
    );
    expect(label).not.toContain('\x1b');
    expect(label).not.toContain('\r');
  });

  it('leaves a normal (non-secret, control-free) value label shape unchanged', () => {
    const label = changedRecordLabel(
      { logicalId: 'A', path: 'P', value: 'NEW', resourceType: 'AWS::S3::Bucket' },
      { hasRecorded: true, recordedValue: 'OLD' }
    );
    expect(label).toBe('A.P (changed since record: OLD → NEW)');
    const plain = changedRecordLabel(
      { logicalId: 'A', path: 'P', value: 'NEW', resourceType: 'AWS::S3::Bucket' },
      { hasRecorded: false, recordedValue: undefined }
    );
    expect(plain).toBe('A.P');
  });
});
