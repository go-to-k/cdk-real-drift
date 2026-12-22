import { afterEach, beforeEach, describe, expect, it } from 'vite-plus/test';
import { CLIENT_CREDENTIALS, shouldPrioritizeEnv } from '../src/read/client-config.js';

const CRED_ENV_KEYS = [
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AMAZON_ACCESS_KEY_ID',
  'AMAZON_SECRET_ACCESS_KEY',
  'AMAZON_SESSION_TOKEN',
  'AWS_PROFILE',
  'AWS_DEFAULT_PROFILE',
  'CDKRD_EXPLICIT_PROFILE',
] as const;

describe('#954 raw-client credential precedence (matches toolkit-lib)', () => {
  let saved: Record<string, string | undefined>;

  beforeEach(() => {
    saved = {};
    for (const k of CRED_ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of CRED_ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('prioritizes env when BOTH env creds and AWS_PROFILE are set (no --profile) — toolkit-lib winner', () => {
    process.env.AWS_ACCESS_KEY_ID = 'AKIAENV';
    process.env.AWS_SECRET_ACCESS_KEY = 'secretenv';
    process.env.AWS_PROFILE = 'dev';
    expect(shouldPrioritizeEnv()).toBe(true);
  });

  it('resolves the ENV identity (not the profile) in the double-source case', async () => {
    process.env.AWS_ACCESS_KEY_ID = 'AKIAENV';
    process.env.AWS_SECRET_ACCESS_KEY = 'secretenv';
    process.env.AWS_SESSION_TOKEN = 'tokenenv';
    process.env.AWS_PROFILE = 'dev';
    const creds = await CLIENT_CREDENTIALS();
    expect(creds.accessKeyId).toBe('AKIAENV');
    expect(creds.secretAccessKey).toBe('secretenv');
    expect(creds.sessionToken).toBe('tokenenv');
  });

  it('does NOT prioritize env when only AWS_PROFILE is set (no env creds) — profile-only, unchanged', () => {
    process.env.AWS_PROFILE = 'dev';
    expect(shouldPrioritizeEnv()).toBe(false);
  });

  it('prioritizes env when only env creds are set (no profile) — same as toolkit-lib; a no-op in practice', () => {
    process.env.AWS_ACCESS_KEY_ID = 'AKIAENV';
    process.env.AWS_SECRET_ACCESS_KEY = 'secretenv';
    expect(shouldPrioritizeEnv()).toBe(true);
  });

  it('does NOT prioritize env when --profile is EXPLICIT (CDKRD_EXPLICIT_PROFILE) — toolkit-lib uses fromIni exclusively', () => {
    process.env.AWS_ACCESS_KEY_ID = 'AKIAENV';
    process.env.AWS_SECRET_ACCESS_KEY = 'secretenv';
    process.env.AWS_PROFILE = 'cliprofile';
    process.env.CDKRD_EXPLICIT_PROFILE = '1';
    expect(shouldPrioritizeEnv()).toBe(false);
  });

  it('honors AWS_DEFAULT_PROFILE and the AMAZON_* env aliases like toolkit-lib', () => {
    process.env.AMAZON_ACCESS_KEY_ID = 'AKIAAMZ';
    process.env.AMAZON_SECRET_ACCESS_KEY = 'secretamz';
    process.env.AWS_DEFAULT_PROFILE = 'dev';
    expect(shouldPrioritizeEnv()).toBe(true);
  });
});
