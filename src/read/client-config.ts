// READ_RETRY is for read clients only: write clients take the shared timeouts but never the
// adaptive retry, since writes are not idempotent.
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  createCredentialChain,
  fromEnv,
  fromNodeProviderChain,
} from '@aws-sdk/credential-providers';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { ProxyRoutingAgent } from './proxy-routing-agent.js';

// Match toolkit-lib: env keys beat AWS_PROFILE unless --profile (SDK default differs). Resolve
// lazily; the verbs set these env vars after module load.

export function shouldPrioritizeEnv(): boolean {
  if (process.env.CDKRD_EXPLICIT_PROFILE) return false;
  const id = process.env.AWS_ACCESS_KEY_ID || process.env.AMAZON_ACCESS_KEY_ID;
  const key = process.env.AWS_SECRET_ACCESS_KEY || process.env.AMAZON_SECRET_ACCESS_KEY;
  return !!id && !!key;
}

export const CLIENT_REQUEST_HANDLER = {
  connectionTimeout: 6_000,
  requestTimeout: 60_000,
  // Without this, requestTimeout only logs a warning and a silent server hangs forever.
  throwOnRequestTimeout: true,
};

// Decide only presence here; getProxyForUrl picks the proxy and applies NO_PROXY per request, as
// HTTP and HTTPS may differ.
export const PROXY_ENV_VARS = [
  'HTTPS_PROXY',
  'https_proxy',
  'HTTP_PROXY',
  'http_proxy',
  'ALL_PROXY',
  'all_proxy',
] as const;

let proxyConfigured: boolean | undefined;

export function isProxyConfigured(): boolean {
  if (proxyConfigured === undefined) {
    // Validate every spelling; do not short-circuit at the first set one.
    let configured = false;
    for (const name of PROXY_ENV_VARS) {
      const value = process.env[name];
      if (value === undefined || value === '') continue;
      if (value.trim() === '') {
        throw new Error(
          `${name} is set to whitespace only. Set it to a proxy URL ` +
            `(e.g. http://proxy.example:8080) or unset it.`
        );
      }
      if (/^socks/i.test(value.trim())) {
        throw new Error(
          `${name} names a SOCKS proxy, which cdkrd does not support (HTTP(S) proxies ` +
            `only). Use an http:// or https:// proxy URL, or unset ${name}.`
        );
      }
      if (!value.includes('://')) {
        // proxy-from-env prefixes a scheme-less value with the request's scheme, so https requests
        // would TLS-handshake a plaintext proxy port.
        throw new Error(
          `${name} has no scheme. Set it to a full proxy URL ` +
            `(e.g. http://proxy.example:8080) or unset ${name}.`
        );
      }
      configured = true;
    }
    proxyConfigured = configured;
  }
  return proxyConfigured;
}

export function resetProxyConfig(): void {
  proxyConfigured = undefined;
}

// Under a proxy, return a fresh handler and agent per client: client.destroy() aborts active
// sockets of a shared agent.
export function clientRequestHandler(): typeof CLIENT_REQUEST_HANDLER | NodeHttpHandler {
  if (!isProxyConfigured()) return CLIENT_REQUEST_HANDLER;
  const agent = new ProxyRoutingAgent();
  return new NodeHttpHandler({
    ...CLIENT_REQUEST_HANDLER,
    httpAgent: agent,
    httpsAgent: agent,
  });
}

// clientConfig covers the inner STS/SSO clients (timeouts, proxy). AssumeRole must source from
// AMBIENT_CREDENTIALS, else a refresh recurses.
export const AMBIENT_CREDENTIALS = (awsIdentityProperties?: Record<string, unknown>) => {
  const requestHandler = clientRequestHandler();
  return (
    shouldPrioritizeEnv()
      ? createCredentialChain(
          fromEnv(),
          fromNodeProviderChain({ clientConfig: { requestHandler } })
        )
      : fromNodeProviderChain({ clientConfig: { requestHandler } })
  )(awsIdentityProperties);
};

type CredentialProvider = typeof AMBIENT_CREDENTIALS;

// SDK clients memoize identity, so anything cached across stacks must key on credentialScopeKey().
export interface RoleScope {
  roleArn: string;
  provider: CredentialProvider;
  error?: Error;
}

export const roleScope = new AsyncLocalStorage<RoleScope>();

export function credentialScopeKey(): string {
  return roleScope.getStore()?.roleArn ?? '';
}

export const CLIENT_CREDENTIALS = (awsIdentityProperties?: Record<string, unknown>) => {
  const scope = roleScope.getStore();
  return scope ? scope.provider(awsIdentityProperties) : AMBIENT_CREDENTIALS(awsIdentityProperties);
};

// Keep requestHandler a getter on both objects: spreading CLIENT_TIMEOUTS into READ_RETRY would
// freeze one handler at module load.
export const CLIENT_TIMEOUTS = {
  credentials: CLIENT_CREDENTIALS,
  get requestHandler() {
    return clientRequestHandler();
  },
};

export const READ_RETRY = {
  maxAttempts: 10,
  retryMode: 'adaptive' as const,
  credentials: CLIENT_CREDENTIALS,
  get requestHandler() {
    return clientRequestHandler();
  },
};
