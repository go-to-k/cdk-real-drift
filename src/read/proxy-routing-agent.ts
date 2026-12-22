/**
 * Routes per request since agents ignore NO_PROXY. Outer and inner need keepAlive; inner cache is
 * per instance as destroy() aborts live requests.
 */

import { Agent as HttpAgent } from 'node:http';
import type { ClientRequest } from 'node:http';
import { Agent as HttpsAgent } from 'node:https';
import { Agent, type AgentConnectOpts } from 'agent-base';
import { HttpProxyAgent } from 'http-proxy-agent';
import { HttpsProxyAgent } from 'https-proxy-agent';
import { getProxyForUrl } from 'proxy-from-env';

/** The SDK does not apply these to an external Agent instance, so they must be set here. */
const INNER_AGENT_OPTIONS = { keepAlive: true, maxSockets: 50 } as const;

function requestUrl(options: AgentConnectOpts): string {
  const secure = options.secureEndpoint;
  const rawHost = options.host ?? 'localhost';
  const host = rawHost.includes(':') && !rawHost.startsWith('[') ? `[${rawHost}]` : rawHost;
  const port = options.port ?? (secure ? 443 : 80);
  return `${secure ? 'https' : 'http'}://${host}:${port}`;
}

export class ProxyRoutingAgent extends Agent {
  constructor() {
    super({ keepAlive: true });
  }

  private readonly innerAgents = new Map<string, HttpAgent>();

  connect(_req: ClientRequest, options: AgentConnectOpts): HttpAgent {
    const secure = options.secureEndpoint;
    const proxyUrl = getProxyForUrl(requestUrl(options));
    const key = `${secure ? 'https' : 'http'}|${proxyUrl || 'direct'}`;

    const cached = this.innerAgents.get(key);
    if (cached) return cached;

    const agent = createInnerAgent(secure, proxyUrl);
    this.innerAgents.set(key, agent);
    return agent;
  }

  override destroy(): void {
    for (const agent of this.innerAgents.values()) {
      agent.destroy();
    }
    this.innerAgents.clear();
    super.destroy();
  }
}

function createInnerAgent(secure: boolean, proxyUrl: string): HttpAgent {
  if (!proxyUrl) {
    return secure ? new HttpsAgent(INNER_AGENT_OPTIONS) : new HttpAgent(INNER_AGENT_OPTIONS);
  }
  return secure
    ? new HttpsProxyAgent<string>(proxyUrl, INNER_AGENT_OPTIONS)
    : new HttpProxyAgent<string>(proxyUrl, INNER_AGENT_OPTIONS);
}
