// ignore.yaml is hand-edited: it is YAML so it can hold comments, and is kept separate from the
// baseline file, which `record` rewrites wholesale.

import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { pid } from 'node:process';
import { type Document, isSeq, parseDocument, YAMLSeq } from 'yaml';
import { isGlob, matchesGlob, matchesPathGlob } from '../commands/glob-match.js';
import { withinStackPath } from '../construct-path.js';
import { isCoverageReadGap } from '../diff/coverage-gap.js';
import type { Finding } from '../types.js';

export interface IgnoreRuleObject {
  path: string;
  stack?: string;
  account?: string;
  region?: string;
  resourceType?: string;
}

export interface CdkrdConfig {
  ignore: IgnoreRuleObject[];
}

const CONFIG_PATH = '.cdkrd/ignore.yaml';
const KNOWN_KEYS = new Set(['ignore']);
const RULE_OBJECT_KEYS = new Set(['path', 'stack', 'account', 'region', 'resourceType']);

const FILE_HEADER =
  '# cdkrd ignore rules — properties cdkrd should stop reporting as drift.\n' +
  '# Each rule: { path, stack?, account?, region?, resourceType? }; `path` is a\n' +
  '# "<constructPath|logicalId>.<property>" glob, the scopes narrow WHERE it applies.\n' +
  '# Add a comment above a rule to record WHY it is ignored.\n';

// Sniff UTF-16 with or without a BOM (PowerShell 5.1 writes it by default); read as UTF-8, a valid
// mapping parses as one scalar.
function looksUtf16(buf: Buffer, nulAtOddIndex: boolean): boolean {
  const n = Math.min(buf.length, 64);
  if (n < 2) return false;
  let pairs = 0;
  for (let i = nulAtOddIndex ? 1 : 0; i < n; i += 2) {
    if (buf[i] !== 0x00) return false;
    pairs++;
  }
  return pairs > 0;
}

function decodeConfig(buf: Buffer): string {
  const encoding =
    buf[0] === 0xff && buf[1] === 0xfe
      ? 'utf-16le'
      : buf[0] === 0xfe && buf[1] === 0xff
        ? 'utf-16be'
        : looksUtf16(buf, true)
          ? 'utf-16le'
          : looksUtf16(buf, false)
            ? 'utf-16be'
            : 'utf-8';
  return new TextDecoder(encoding).decode(buf);
}

export async function loadConfig(): Promise<CdkrdConfig> {
  let raw: string;
  try {
    raw = decodeConfig(await readFile(CONFIG_PATH));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ignore: [] };
    throw e;
  }
  return parseConfigRaw(raw);
}

export function parseConfigRaw(raw: string): CdkrdConfig {
  let parsed: unknown;
  const doc = parseDocument(raw, { prettyErrors: true });
  const [firstError] = doc.errors;
  if (firstError !== undefined) {
    const more = doc.errors.length > 1 ? ` (+${doc.errors.length - 1} more)` : '';
    throw new Error(`${CONFIG_PATH} is not valid YAML: ${firstError.message}${more}`);
  }
  try {
    parsed = doc.toJS();
  } catch (e) {
    // An unquoted glob starting with `*` parses as a YAML alias: no doc.errors, but toJS() throws.
    const msg = (e as Error).message;
    const hint = /alias|anchor/i.test(msg)
      ? ' — a glob path starting with "*" or "?" must be quoted (e.g. `path: "*.DesiredCount"`) so it is read as a literal, not YAML alias/anchor syntax'
      : '';
    throw new Error(`${CONFIG_PATH} is not valid YAML: ${msg}${hint}`);
  }
  if (parsed === null || parsed === undefined) return { ignore: [] };
  if (typeof parsed !== 'object' || Array.isArray(parsed))
    throw new Error(`${CONFIG_PATH} must be a YAML mapping`);
  const unknown = Object.keys(parsed).filter((k) => !KNOWN_KEYS.has(k));
  if (unknown.length > 0)
    throw new Error(
      `${CONFIG_PATH}: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: ${[...KNOWN_KEYS].map((k) => `"${k}"`).join(', ')}`
    );
  const ignore = (parsed as Record<string, unknown>).ignore ?? [];
  if (!Array.isArray(ignore)) throw new Error(`${CONFIG_PATH}: "ignore" must be an array`);
  ignore.forEach((entry, i) => validateIgnoreEntry(entry, i));
  return { ignore: ignore as IgnoreRuleObject[] };
}

export function isUniversalPath(path: string): boolean {
  return path.replace(/[*?.[\]/]/g, '') === '';
}

function validateIgnoreEntry(entry: unknown, index: number): void {
  const at = `${CONFIG_PATH}: "ignore"[${index}]`;
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry))
    throw new Error(`${at} must be a mapping { path, stack?, account?, region?, resourceType? }`);
  const obj = entry as Record<string, unknown>;
  const unknown = Object.keys(obj).filter((k) => !RULE_OBJECT_KEYS.has(k));
  if (unknown.length > 0)
    throw new Error(
      `${at}: unknown key(s) ${unknown.map((k) => `"${k}"`).join(', ')} — known keys: "path", "stack", "account", "region", "resourceType"`
    );
  if (typeof obj.path !== 'string')
    throw new Error(`${at}: "path" is required and must be a string`);
  if (obj.path === '') throw new Error(`${at}: "path" must not be empty`);
  if (typeof obj.resourceType !== 'undefined' && typeof obj.resourceType !== 'string')
    throw new Error(`${at}: "resourceType" must be a string`);
  if (obj.resourceType === '')
    throw new Error(`${at}: "resourceType" must not be empty (omit it to match any type)`);
  // Only a glob-free `resourceType` counts as a literal scope that permits an all-wildcard `path`.
  const exactType = typeof obj.resourceType === 'string' && !isGlob(obj.resourceType);
  if (isUniversalPath(obj.path) && !exactType)
    throw new Error(
      `${at}: "path" must not be an all-wildcard pattern ("${obj.path}") — it would ignore every finding; name at least one literal path segment (or scope it with an exact "resourceType")`
    );
  for (const k of ['stack', 'account', 'region'] as const) {
    if (obj[k] !== undefined && typeof obj[k] !== 'string')
      throw new Error(`${at}: "${k}" must be a string`);
    if (obj[k] === '')
      throw new Error(`${at}: "${k}" must not be empty (omit it to leave the axis unscoped)`);
  }
}

/**
 * `added` findings must key on logicalId: their constructPath is a non-unique display label that
 * would also silence sibling resources.
 */
export function ignoreRuleFor(
  finding: Finding,
  stackName = '',
  accountId = '',
  region = ''
): IgnoreRuleObject {
  const withinStack =
    finding.constructPath && finding.tier !== 'added'
      ? withinStackPath(finding.constructPath, stackName)
      : finding.logicalId;
  const id = withinStack || finding.logicalId;
  // Finding paths can contain literal `*` / `?` (e.g. `MethodSettings[*]`); unescaped they would
  // widen the rule.
  const rawPath = finding.path ? `${id}.${finding.path}` : id;
  const rule: IgnoreRuleObject = { path: escapeGlobLiterals(rawPath) };
  if (stackName) rule.stack = stackName;
  if (accountId) rule.account = accountId;
  if (region) rule.region = region;
  return rule;
}

export function escapeGlobLiterals(literal: string): string {
  return literal.replace(/\\/g, '\\\\').replace(/[*?]/g, '\\$&');
}

function ruleKey(r: IgnoreRuleObject): string {
  return JSON.stringify([
    r.path,
    r.stack ?? null,
    r.account ?? null,
    r.region ?? null,
    r.resourceType ?? null,
  ]);
}

function orderedRule(r: IgnoreRuleObject): Record<string, string> {
  const o: Record<string, string> = { path: r.path };
  if (r.stack !== undefined) o.stack = r.stack;
  if (r.account !== undefined) o.account = r.account;
  if (r.region !== undefined) o.region = r.region;
  if (r.resourceType !== undefined) o.resourceType = r.resourceType;
  return o;
}

/** Append-only: never re-sort, or the user's YAML comments detach from their rules. */
export function mergeIgnoreRules(
  existing: IgnoreRuleObject[],
  incoming: IgnoreRuleObject[]
): { merged: IgnoreRuleObject[]; added: IgnoreRuleObject[]; alreadyPresent: IgnoreRuleObject[] } {
  const have = new Set(existing.map(ruleKey));
  const added: IgnoreRuleObject[] = [];
  const alreadyPresent: IgnoreRuleObject[] = [];
  const seen = new Set<string>();
  for (const rule of incoming) {
    const key = ruleKey(rule);
    if (seen.has(key)) continue;
    seen.add(key);
    if (have.has(key)) alreadyPresent.push(rule);
    else added.push(rule);
  }
  return { merged: [...existing, ...added], added, alreadyPresent };
}

function appendRulesToYaml(existingRaw: string | undefined, added: IgnoreRuleObject[]): string {
  const doc: Document =
    existingRaw !== undefined && existingRaw.trim() !== ''
      ? parseDocument(existingRaw)
      : parseDocument(`${FILE_HEADER}ignore:\n`);
  let seq = doc.get('ignore');
  if (!isSeq(seq)) {
    seq = new YAMLSeq();
    doc.set('ignore', seq);
  }
  for (const rule of added) (seq as YAMLSeq).add(doc.createNode(orderedRule(rule)));
  return doc.toString();
}

/**
 * Temp file must be a sibling of dest so rename is atomic; a truncated file can still be valid
 * YAML that over-matches.
 */
let tmpCounter = 0;
async function atomicWrite(dest: string, content: string): Promise<void> {
  const tmp = `${dest}.${pid}.${tmpCounter++}.tmp`;
  try {
    await writeFile(tmp, content);
    await rename(tmp, dest);
  } catch (e) {
    await unlink(tmp).catch(() => {});
    throw e;
  }
}

export async function addIgnoreRules(
  newRules: IgnoreRuleObject[]
): Promise<{ path: string; added: IgnoreRuleObject[]; alreadyPresent: IgnoreRuleObject[] }> {
  const config = await loadConfig();
  const firstPass = mergeIgnoreRules(config.ignore, newRules);
  // Validate before writing: a bad rule on disk makes every later loadConfig throw.
  firstPass.added.forEach((rule, i) => validateIgnoreEntry(rule, i));
  if (firstPass.added.length === 0) {
    return { path: CONFIG_PATH, added: firstPass.added, alreadyPresent: firstPass.alreadyPresent };
  }
  await mkdir(dirname(CONFIG_PATH), { recursive: true });
  let existingRaw: string | undefined;
  try {
    existingRaw = decodeConfig(await readFile(CONFIG_PATH));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
  }
  // Dedupe against the same bytes as the write basis; a second read could clobber a concurrent
  // writer's rule.
  const existingRules =
    existingRaw !== undefined && existingRaw.trim() !== ''
      ? parseConfigRaw(existingRaw).ignore
      : [];
  const { added, alreadyPresent } = mergeIgnoreRules(existingRules, newRules);
  if (added.length === 0) {
    return { path: CONFIG_PATH, added, alreadyPresent };
  }
  await atomicWrite(CONFIG_PATH, appendRulesToYaml(existingRaw, added));
  return { path: CONFIG_PATH, added, alreadyPresent };
}

interface IgnoreRule {
  raw: string;
  pathPattern: string;
  stackGlob?: string | undefined;
  accountGlob?: string | undefined;
  regionGlob?: string | undefined;
  resourceTypeGlob?: string | undefined;
}

export function parseIgnoreRule(entry: IgnoreRuleObject): IgnoreRule {
  const scope = [
    entry.stack !== undefined ? `stack:${entry.stack}` : undefined,
    entry.account !== undefined ? `account:${entry.account}` : undefined,
    entry.region !== undefined ? `region:${entry.region}` : undefined,
    entry.resourceType !== undefined ? `resourceType:${entry.resourceType}` : undefined,
  ].filter((s): s is string => s !== undefined);
  return {
    raw: scope.length > 0 ? `${entry.path} (${scope.join(', ')})` : entry.path,
    pathPattern: entry.path,
    stackGlob: entry.stack,
    accountGlob: entry.account,
    regionGlob: entry.region,
    resourceTypeGlob: entry.resourceType,
  };
}

/**
 * wholeResource (`added`) ids are atomic and may contain `.` `[` `/`: match only the full target
 * or bare parent, or siblings get silenced.
 */
function pathMatches(pattern: string, target: string, wholeResource = false): boolean {
  if (matchesPathGlob(pattern, target)) return true;
  if (wholeResource) {
    if (matchesGlob(pattern, target)) return true;
    const firstSlash = target.indexOf('/');
    return firstSlash > 0 && matchesGlob(pattern, target.slice(0, firstSlash));
  }
  let t = target;
  while (true) {
    const cut = Math.max(t.lastIndexOf('.'), t.lastIndexOf('['), t.lastIndexOf('/'));
    if (cut <= 0) break;
    t = t.slice(0, cut);
    if (matchesPathGlob(pattern, t)) return true;
  }
  return false;
}

/**
 * Never ignore `deleted`; coverage gaps are only acknowledged (never re-tagged) so they stay
 * reported.
 */
export interface IgnoreScope {
  stackName: string;
  accountId: string;
  region: string;
}

export function applyIgnores(
  findings: Finding[],
  scope: IgnoreScope,
  config: CdkrdConfig
): Finding[] {
  if (config.ignore.length === 0) return findings;
  const { stackName, accountId, region } = scope;
  const rules = config.ignore.map(parseIgnoreRule);
  return findings.map((f) => {
    const gap = f.tier === 'skipped' || isCoverageReadGap(f);
    if (f.tier !== 'declared' && f.tier !== 'undeclared' && f.tier !== 'added' && !gap) return f;
    const suffix = f.path ? `.${f.path}` : '';
    const wholeResource = f.tier === 'added';
    const targets = [`${f.logicalId}${suffix}`];
    if (f.constructPath) {
      targets.push(`${withinStackPath(f.constructPath, stackName)}${suffix}`);
      targets.push(`${f.constructPath}${suffix}`);
    }
    const hit = rules.find(
      (r) =>
        (r.stackGlob === undefined || matchesGlob(r.stackGlob, stackName)) &&
        (r.accountGlob === undefined || matchesGlob(r.accountGlob, accountId)) &&
        (r.regionGlob === undefined || matchesGlob(r.regionGlob, region)) &&
        (r.resourceTypeGlob === undefined || matchesGlob(r.resourceTypeGlob, f.resourceType)) &&
        targets.some((t) => pathMatches(r.pathPattern, t, wholeResource))
    );
    if (!hit) return f;
    if (gap) return { ...f, acknowledgedBy: hit.raw };
    // Drop `unrecorded`: report sections filter on the flag, not the tier.
    const { unrecorded: _unrecorded, ...rest } = f;
    return {
      ...rest,
      tier: 'ignored',
      note: `ignored by config rule "${hit.raw}"`,
      ...(f.tier ? { ignoredFrom: f.tier } : {}),
    };
  });
}
