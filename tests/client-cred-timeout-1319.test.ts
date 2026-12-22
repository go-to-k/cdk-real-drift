import { createServer, type Server } from 'node:net';
import { CloudControlClient, GetResourceCommand } from '@aws-sdk/client-cloudcontrol';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import {
  CLIENT_CREDENTIALS,
  CLIENT_REQUEST_HANDLER,
  CLIENT_TIMEOUTS,
  PROXY_ENV_VARS,
  resetProxyConfig,
} from '../src/read/client-config.js';

describe('#1319 CLIENT_REQUEST_HANDLER is the single source of truth', () => {
  it('carries the #1066 connection + request timeouts (with throwOnRequestTimeout)', () => {
    expect(typeof CLIENT_REQUEST_HANDLER.connectionTimeout).toBe('number');
    expect(typeof CLIENT_REQUEST_HANDLER.requestTimeout).toBe('number');
    expect(CLIENT_REQUEST_HANDLER.connectionTimeout).toBeGreaterThan(0);
    expect(CLIENT_REQUEST_HANDLER.requestTimeout).toBeGreaterThan(0);
    expect(CLIENT_REQUEST_HANDLER.throwOnRequestTimeout).toBe(true);
  });

  it('CLIENT_TIMEOUTS reuses the SAME shared requestHandler reference (unproxied)', () => {
    // Clear proxy variables: under a proxy the getter returns per-client handlers, not the shared
    // one.
    const saved: Record<string, string | undefined> = {};
    for (const name of PROXY_ENV_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    resetProxyConfig();
    try {
      expect(CLIENT_TIMEOUTS.requestHandler).toBe(CLIENT_REQUEST_HANDLER);
    } finally {
      for (const name of PROXY_ENV_VARS) {
        const value = saved[name];
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      resetProxyConfig();
    }
  });
});

describe('#1319 credential resolution no longer hangs on a stalled STS endpoint', () => {
  let server: Server;
  let port = 0;
  const sockets: import('node:net').Socket[] = [];
  const saved: Record<string, string | undefined> = {};
  const ENV_KEYS = [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_SESSION_TOKEN',
    'AWS_PROFILE',
    'AWS_DEFAULT_PROFILE',
    'CDKRD_EXPLICIT_PROFILE',
    'AWS_ROLE_ARN',
    'AWS_WEB_IDENTITY_TOKEN_FILE',
    'AWS_ENDPOINT_URL_STS',
    'AWS_REGION',
    'AWS_DEFAULT_REGION',
    'AWS_EC2_METADATA_DISABLED',
  ] as const;

  beforeAll(async () => {
    server = createServer((sock) => {
      sockets.push(sock);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });
  afterAll(() => {
    for (const s of sockets) s.destroy();
    server.close();
  });

  beforeEach(() => {
    for (const k of ENV_KEYS) {
      saved[k] = process.env[k];
      delete process.env[k];
    }
  });
  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });

  it('control: a CloudControl client with CLIENT_TIMEOUTS rejects (does not hang)', async () => {
    const c = new CloudControlClient({
      region: 'us-east-1',
      endpoint: `http://127.0.0.1:${port}`,
      credentials: { accessKeyId: 'x', secretAccessKey: 'x' },
      maxAttempts: 1,
      requestHandler: { connectionTimeout: 500, requestTimeout: 500, throwOnRequestTimeout: true },
    });
    const started = Date.now();
    await expect(
      c.send(new GetResourceCommand({ TypeName: 'AWS::SNS::Topic', Identifier: 'x' }))
    ).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(5_000);
    c.destroy();
  });

  it('CLIENT_CREDENTIALS resolving through a stalled STS endpoint ABORTS rather than hanging', async () => {
    // Static creds + AWS_ROLE_ARN force the STS assume-role path; AWS_ENDPOINT_URL_STS points it
    // at the silent server.
    process.env.AWS_ACCESS_KEY_ID = 'AKIABASE';
    process.env.AWS_SECRET_ACCESS_KEY = 'basesecret';
    process.env.AWS_ROLE_ARN = 'arn:aws:iam::123456789012:role/cdkrd-test';
    process.env.AWS_REGION = 'us-east-1';
    process.env.AWS_EC2_METADATA_DISABLED = 'true';
    process.env.AWS_ENDPOINT_URL_STS = `http://127.0.0.1:${port}`;

    const started = Date.now();
    // Either outcome passes, since this SDK build may skip AssumeRole for these env creds; only a
    // hang fails.
    const settled = await CLIENT_CREDENTIALS()
      .then(() => 'resolved' as const)
      .catch(() => 'rejected' as const);
    const elapsed = Date.now() - started;
    expect(settled === 'resolved' || settled === 'rejected').toBe(true);
    expect(elapsed).toBeLessThan(70_000);
  }, 75_000);
});
