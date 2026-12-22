import { CloudControlClient } from '@aws-sdk/client-cloudcontrol';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { CommonArgs } from '../cli-args.js';
import { resolveApp } from '../synth/resolve-app.js';
import type { LocalAssetHashes } from '../synth/local-assets.js';
import type { DiscoveredStack } from '../synth/synth.js';
import { discoverStacks } from '../synth/synth.js';
import { isGlob, matchesGlob } from './glob-match.js';

function regionFromIniFile(path: string, section: string): string | undefined {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
  let inSection = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    const header = /^\[([^\]]+)\]$/.exec(line);
    if (header) {
      inSection = header[1]!.trim() === section;
      continue;
    }
    if (inSection) {
      const m = /^region\s*=\s*(\S+)/.exec(line);
      if (m) return m[1];
    }
  }
  return undefined;
}

export function defaultProfileRegionFromIni(): string | undefined {
  const home = homedir();
  const credPath = process.env.AWS_SHARED_CREDENTIALS_FILE || join(home, '.aws', 'credentials');
  const cfgPath = process.env.AWS_CONFIG_FILE || join(home, '.aws', 'config');
  return regionFromIniFile(credPath, 'default') ?? regionFromIniFile(cfgPath, 'default');
}

// IMDS is link-local, so this fetch must bypass HTTPS_PROXY.
export async function regionFromImds(): Promise<string | undefined> {
  if (process.env.AWS_EC2_METADATA_DISABLED === 'true') return undefined;
  const base = 'http://169.254.169.254';
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 1000);
  try {
    const tokenRes = await fetch(`${base}/latest/api/token`, {
      method: 'PUT',
      headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '60' },
      signal: ac.signal,
    });
    const headers: Record<string, string> = {};
    if (tokenRes.ok) headers['x-aws-ec2-metadata-token'] = (await tokenRes.text()).trim();
    const regionRes = await fetch(`${base}/latest/meta-data/placement/region`, {
      headers,
      signal: ac.signal,
    });
    if (!regionRes.ok) return undefined;
    const region = (await regionRes.text()).trim();
    return region.length > 0 ? region : undefined;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveProfileRegion(
  profile: string | undefined
): Promise<string | undefined> {
  try {
    // Sends no request, so no shared client config; it must own its transport because destroy()
    // tears down the handler's agents.
    const client = new CloudControlClient(profile ? { profile } : {});
    const region = await client.config.region();
    client.destroy();
    if (typeof region === 'string' && region.length > 0) return region;
  } catch {
    // the SDK throws "Region is missing" when nothing resolves — fall through to the richer
    // fallbacks the
  }
  return defaultProfileRegionFromIni() ?? (await regionFromImds());
}

export interface ResolvedStack {
  stackName: string;
  region: string | undefined;
  account: string | undefined;
  template: Record<string, unknown>;
  localAssetHashes?: LocalAssetHashes;
}

export function positionalMatchesStack(
  positional: string,
  stack: { stackName: string; hierarchicalId?: string | undefined }
): boolean {
  const hierarchicalId = stack.hierarchicalId ?? stack.stackName;
  if (isGlob(positional)) {
    return matchesGlob(positional, stack.stackName) || matchesGlob(positional, hierarchicalId);
  }
  return positional === stack.stackName || positional === hierarchicalId;
}

/**
 * Synth validates only hierarchicalId-selected stacks, so a stackName positional skips error
 * annotations; re-check here.
 */
export function assertNoStackErrors(
  selected: readonly { stackName: string; errorMessages?: readonly string[] | undefined }[]
): void {
  const lines: string[] = [];
  for (const s of selected) {
    for (const msg of s.errorMessages ?? []) lines.push(`  ${s.stackName}: ${msg}`);
  }
  if (lines.length > 0) {
    throw new Error(
      `the CDK app synthesized with ${lines.length} error(s) (an Annotations.addError — cdk-nag / ` +
        'security aspect / do-not-deploy guard) on the selected stack(s); refusing to read or ' +
        `revert an app in an error state:\n${lines.join('\n')}`
    );
  }
}

export async function resolveStacks(a: CommonArgs): Promise<ResolvedStack[]> {
  if (a.all && a.stackNames.length > 0) {
    throw new Error(
      `--all cannot be combined with named stacks (${a.stackNames.join(', ')}): --all targets every stack the app defines. Drop --all to scope to the named stacks, or drop the names to target all.`
    );
  }
  const app = resolveApp(a.app);
  if (!app) {
    throw new Error(
      'cdkrd needs a CDK app: run in a directory with cdk.json, pass --app "<cmd>" or --app <cdk.out> (a pre-synthesized assembly), or set $CDKRD_APP'
    );
  }
  const scopePatterns = !a.all && a.stackNames.length > 0 ? a.stackNames : undefined;

  // Backfill a.region before discovery: check --pre-deploy synths again and both synths must see
  // the same region env.
  if (!a.region) {
    a.region = await resolveProfileRegion(a.profile);
  }
  const fallbackRegion = a.region;

  const discovered = await discoverStacks(app, {
    region: a.region,
    profile: a.profile,
    context: a.context,
    stackPatterns: scopePatterns,
  });

  if (a.all || a.stackNames.length === 0) {
    assertNoStackErrors(discovered);
    return discovered.map((s) => ({
      stackName: s.stackName,
      region: s.region ?? fallbackRegion,
      account: s.account,
      template: s.template,
      ...(s.localAssetHashes !== undefined && { localAssetHashes: s.localAssetHashes }),
    }));
  }

  const seen = new Set<string>();
  const out: ResolvedStack[] = [];
  const selectedByKey = new Map<string, DiscoveredStack>();
  const add = (
    stackName: string,
    region: string | undefined,
    account: string | undefined,
    template: Record<string, unknown>,
    localAssetHashes?: LocalAssetHashes
  ): void => {
    const key = `${stackName}\0${region ?? ''}\0${account ?? ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      stackName,
      region,
      account,
      template,
      ...(localAssetHashes !== undefined && { localAssetHashes }),
    });
  };
  const known = (): string =>
    discovered
      .map((s) =>
        s.hierarchicalId === s.stackName ? s.stackName : `${s.hierarchicalId} (${s.stackName})`
      )
      .join(', ') || 'none';
  const select = (s: DiscoveredStack): void => {
    add(s.stackName, s.region ?? fallbackRegion, s.account, s.template, s.localAssetHashes);
    selectedByKey.set(`${s.stackName}\0${s.region ?? ''}\0${s.account ?? ''}`, s);
  };
  for (const name of a.stackNames) {
    const hits = discovered.filter((s) => positionalMatchesStack(name, s));
    if (isGlob(name)) {
      if (hits.length === 0)
        throw new Error(
          `glob "${name}" matched no stacks defined by the CDK app (found: ${known()})`
        );
      for (const hit of hits) select(hit);
    } else {
      if (hits.length === 0)
        throw new Error(`stack "${name}" is not defined by the CDK app (found: ${known()})`);
      for (const hit of hits) select(hit);
    }
  }
  assertNoStackErrors([...selectedByKey.values()]);
  if (out.length === 0) {
    throw new Error(`no stacks match ${a.stackNames.join(', ')} (found: ${known()})`);
  }
  return out;
}
