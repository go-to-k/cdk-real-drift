import { createServer, type Server } from 'node:net';
import { CloudControlClient, GetResourceCommand } from '@aws-sdk/client-cloudcontrol';
import { afterEach, afterAll, beforeEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import {
  CLIENT_REQUEST_HANDLER,
  CLIENT_TIMEOUTS,
  PROXY_ENV_VARS,
  READ_RETRY,
  resetProxyConfig,
} from '../src/read/client-config.js';

// Clear proxy variables: under a proxy the `requestHandler` getter returns a per-client handler
// instead of the shared one.
describe('#1066 CLIENT_TIMEOUTS config (unproxied)', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => {
    for (const name of PROXY_ENV_VARS) {
      saved[name] = process.env[name];
      delete process.env[name];
    }
    resetProxyConfig();
  });
  afterEach(() => {
    for (const name of PROXY_ENV_VARS) {
      const value = saved[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    resetProxyConfig();
  });

  it('hands every client the shared option bag with connectionTimeout and requestTimeout', () => {
    expect(CLIENT_TIMEOUTS.requestHandler).toBe(CLIENT_REQUEST_HANDLER);
    expect(CLIENT_REQUEST_HANDLER.connectionTimeout).toBeGreaterThan(0);
    expect(CLIENT_REQUEST_HANDLER.requestTimeout).toBeGreaterThan(0);
    expect(CLIENT_REQUEST_HANDLER.throwOnRequestTimeout).toBe(true);
  });

  it('READ_RETRY keeps the adaptive read retry AND inherits the timeouts', () => {
    expect(READ_RETRY.retryMode).toBe('adaptive');
    expect(READ_RETRY.maxAttempts).toBe(10);
    expect(READ_RETRY.requestHandler).toBe(CLIENT_TIMEOUTS.requestHandler);
  });
});

describe('#1066 a silent server no longer hangs forever (requestTimeout aborts)', () => {
  let server: Server;
  let port = 0;
  const sockets: import('node:net').Socket[] = [];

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

  it('rejects within the timeout window instead of hanging', async () => {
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
    const elapsed = Date.now() - started;
    expect(elapsed).toBeLessThan(5_000);
    c.destroy();
  });
});
