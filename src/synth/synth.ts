import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { StackSelector } from '@aws-cdk/toolkit-lib';
import {
  BaseCredentials,
  CdkAppMultiContext,
  StackSelectionStrategy,
  Toolkit,
} from '@aws-cdk/toolkit-lib';
import { isProxyConfigured } from '../read/client-config.js';
import { ProxyRoutingAgent } from '../read/proxy-routing-agent.js';
import { QuietIoHost } from './io-host.js';
import {
  assetManifestFilesOf,
  localFileAssetHashes,
  type LocalAssetHashes,
} from './local-assets.js';
import {
  collectMissingRecursively,
  missingContextKeys,
  missingContextWarning,
} from './missing-context.js';

// toolkit-lib's own SDK clients ignore HTTPS_PROXY, so pass the proxy agent explicitly.
export function proxyHttpOptions(): { httpOptions?: { agent: ProxyRoutingAgent } } {
  return isProxyConfigured() ? { httpOptions: { agent: new ProxyRoutingAgent() } } : {};
}

export interface SynthOptions {
  region?: string | undefined;
  profile?: string | undefined;
  context?: Record<string, string>;
  preDeploy?: boolean;
  stackPatterns?: string[] | undefined;
}

/**
 * PATTERN_MATCH, not PATTERN_MUST_MATCH: patterns match hierarchical ids, so a valid stack name
 * may match nothing.
 */
export function buildStackSelector(patterns: string[] | undefined): StackSelector | undefined {
  if (!patterns || patterns.length === 0) return undefined;
  return { strategy: StackSelectionStrategy.PATTERN_MATCH, patterns };
}

export interface SynthStack {
  stackName: string;
  hierarchicalId: string;
  region: string | undefined;
  account: string | undefined;
  // Selector-scoped synth can skip error validation (stackName-form patterns), so selected stacks
  // are re-checked for these.
  errorMessages: string[];
  template: Record<string, unknown>;
  localAssetHashes?: LocalAssetHashes;
}

// Must also match multi-part regions such as us-gov-west-1 and us-isob-east-1.
export const CONCRETE_REGION = /^[a-z]{2}(-[a-z]+)+-\d+$/;

export const CONCRETE_ACCOUNT = /^\d{12}$/;

// Literal because toolkit-lib does not re-export the SynthesisMessageLevel enum.
const SYNTHESIS_ERROR_LEVEL = 'error';

interface SynthMessageLike {
  readonly level: string;
  readonly entry?: { readonly data?: unknown } | undefined;
}

export function stackErrorMessages(messages: readonly SynthMessageLike[] | undefined): string[] {
  if (!messages) return [];
  return messages
    .filter((m) => m.level === SYNTHESIS_ERROR_LEVEL)
    .map((m) => {
      const data = m.entry?.data;
      return typeof data === 'string' && data.length > 0 ? data : 'error';
    });
}

export function concreteAccount(raw: string | undefined): string | undefined {
  return raw && CONCRETE_ACCOUNT.test(raw) ? raw : undefined;
}

export function contextIgnoredWarning(
  isDir: boolean,
  context: Record<string, string>
): string | null {
  const keys = Object.keys(context);
  if (!isDir || keys.length === 0) return null;
  return (
    `ignoring -c/--context (${keys.join(', ')}): --app points at a pre-synthesized cloud-assembly ` +
    'directory, whose context was baked in at synth time — there is no CDK app to re-run with new ' +
    'context. To apply new context, point --app at the CDK app itself (not its cdk.out).'
  );
}

/** Delete only a context file that synth itself created and that is empty; never a user's file. */
export function shouldRemoveEmptyContextFile(existedBefore: boolean, existsNow: boolean): boolean {
  return !existedBefore && existsNow;
}

function isEmptyContextJson(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '{}') return true;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      Object.keys(parsed).length === 0
    );
  } catch {
    return false;
  }
}

function cleanupEmptyContextFile(file: string, existedBefore: boolean): void {
  if (!shouldRemoveEmptyContextFile(existedBefore, existsSync(file))) return;
  try {
    if (isEmptyContextJson(readFileSync(file, 'utf-8'))) rmSync(file);
  } catch {
    // best-effort: never fail a check because we could not tidy an empty context file.
  }
}

// Tolerance for coarse filesystem mtime granularity and slight clock skew.
export const ASSEMBLY_FRESHNESS_TOLERANCE_MS = 2000;

/**
 * toolkit-lib does not check that the --app command wrote the manifest; a stale cdk.out would
 * become desired state.
 */
export function assertAssemblyFresh(
  manifestPath: string,
  synthStart: number,
  isDir: boolean
): void {
  if (isDir) return;
  const stale = () => {
    throw new Error(
      `the --app command exited 0 but did not produce a cloud assembly (${manifestPath} was not ` +
        'written by this run) — the app must synthesize a cloud assembly (did app.synth()/the ' +
        'CDK app run?)'
    );
  };
  if (!existsSync(manifestPath)) stale();
  if (statSync(manifestPath).mtimeMs < synthStart - ASSEMBLY_FRESHNESS_TOLERANCE_MS) stale();
}

export async function synthApp(app: string, opts: SynthOptions = {}): Promise<SynthStack[]> {
  const { region, profile, context = {} } = opts;
  const stackSelector = buildStackSelector(opts.stackPatterns);
  const toolkit = new Toolkit({
    ioHost: new QuietIoHost(),
    sdkConfig: {
      baseCredentials: BaseCredentials.awsCliCompatible({
        ...(region && { defaultRegion: region }),
        ...(profile && { profile }),
      }),
      ...proxyHttpOptions(),
    },
  });

  const p = resolve(app);
  const isDir = existsSync(p) && statSync(p).isDirectory();
  const contextFile = resolve(process.cwd(), 'cdk.context.json');
  const contextFileExistedBefore = !isDir && existsSync(contextFile);
  let source;
  if (isDir) {
    const ignored = contextIgnoredWarning(isDir, context);
    if (ignored) console.error(`warning: ${ignored}`);
    source = await toolkit.fromAssemblyDirectory(p, { failOnMissingContext: false });
  } else {
    const hasOverrides = Object.keys(context).length > 0;
    const env: Record<string, string> = {};
    if (region) {
      env.AWS_REGION = region;
      env.CDK_DEFAULT_REGION = region;
    }
    if (profile) env.AWS_PROFILE = profile;
    source = await toolkit.fromCdkApp(app, {
      ...(Object.keys(env).length > 0 && { env }),
      ...(hasOverrides && { contextStore: new CdkAppMultiContext(process.cwd(), context) }),
    });
  }

  // Omit `stacks` when unscoped: toolkit-lib then defaults to ALL_STACKS.
  const synthStart = Date.now();
  const cached = await toolkit.synth(source, stackSelector ? { stacks: stackSelector } : undefined);
  if (!isDir) cleanupEmptyContextFile(contextFile, contextFileExistedBefore);
  try {
    // Keep inside the try so `cached.dispose()` still runs on throw.
    assertAssemblyFresh(join(cached.cloudAssembly.directory, 'manifest.json'), synthStart, isDir);
    // Collect `missing` recursively: nested Stage assemblies record their own, not in the
    // top-level manifest.
    const missingKeys = missingContextKeys(collectMissingRecursively(cached.cloudAssembly));
    if (missingKeys.length > 0) {
      const msg = missingContextWarning(missingKeys, { preDeploy: opts.preDeploy });
      if (opts.preDeploy) throw new Error(msg ?? 'unresolved CDK context lookups');
      console.error(`warning: ${msg}`);
    }

    // `stacks` omits stacks nested in a CDK Stage; use `stacksRecursively`.
    return cached.cloudAssembly.stacksRecursively.map((s) => ({
      stackName: s.stackName,
      hierarchicalId: s.hierarchicalId,
      region: CONCRETE_REGION.test(s.environment.region) ? s.environment.region : undefined,
      account: concreteAccount(s.environment.account),
      errorMessages: stackErrorMessages(s.messages),
      template: s.template as Record<string, unknown>,
      localAssetHashes: localFileAssetHashes(assetManifestFilesOf(s)),
    }));
  } finally {
    await cached.dispose();
  }
}

export interface DiscoveredStack {
  stackName: string;
  hierarchicalId: string;
  region: string | undefined;
  account: string | undefined;
  errorMessages: string[];
  template: Record<string, unknown>;
  localAssetHashes?: LocalAssetHashes;
}

export async function discoverStacks(
  app: string,
  opts: SynthOptions = {}
): Promise<DiscoveredStack[]> {
  return (await synthApp(app, opts)).map((s) => ({
    stackName: s.stackName,
    hierarchicalId: s.hierarchicalId,
    region: s.region,
    account: s.account,
    errorMessages: s.errorMessages,
    template: s.template,
    ...(s.localAssetHashes !== undefined && { localAssetHashes: s.localAssetHashes }),
  }));
}
