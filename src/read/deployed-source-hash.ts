import { createHash } from 'node:crypto';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import {
  DEPLOYED_SOURCE_VERIFIABLE,
  recordedKey,
  sourceRedeployedKeys,
  type BaselineFile,
} from '../baseline/baseline-file.js';
import type { LocalAssetHashes } from '../synth/local-assets.js';
import type { Finding } from '../types.js';
import { credentialScopeKey, READ_RETRY } from './client-config.js';

export interface S3ObjectRef {
  bucket: string;
  key: string;
  versionId?: string | undefined;
}

export type S3Sha256Fetcher = (ref: S3ObjectRef, region: string) => Promise<string>;

const s3Clients = new Map<string, S3Client>();

export const fetchS3Sha256Base64: S3Sha256Fetcher = async (ref, region) => {
  const key = `${credentialScopeKey()}|${region}`;
  let s3 = s3Clients.get(key);
  if (s3 === undefined) {
    s3 = new S3Client({ region, followRegionRedirects: true, ...READ_RETRY });
    s3Clients.set(key, s3);
  }
  const obj = await s3.send(
    new GetObjectCommand({
      Bucket: ref.bucket,
      Key: ref.key,
      ...(ref.versionId !== undefined && { VersionId: ref.versionId }),
    })
  );
  const body = obj.Body as AsyncIterable<Uint8Array> | undefined;
  if (body === undefined) throw new Error('empty S3 object body');
  const h = createHash('sha256');
  for await (const chunk of body) h.update(chunk);
  return h.digest('base64');
};

const FETCH_CONCURRENCY = 4;

export function lambdaCodeS3Ref(
  declared: Record<string, unknown> | undefined
): S3ObjectRef | undefined {
  const code = declared?.['Code'];
  if (code === null || typeof code !== 'object' || Array.isArray(code)) return undefined;
  const { S3Bucket, S3Key, S3ObjectVersion } = code as Record<string, unknown>;
  if (typeof S3Bucket !== 'string' || typeof S3Key !== 'string') return undefined;
  if (S3ObjectVersion !== undefined && typeof S3ObjectVersion !== 'string') return undefined;
  return { bucket: S3Bucket, key: S3Key, versionId: S3ObjectVersion };
}

// CDK asset keys are content-addressed, so a matching key means identical bytes (not so for a
// custom assetHash).
function localAssetHash(
  f: Finding,
  declared: Record<string, unknown> | undefined,
  localAssets: LocalAssetHashes | undefined
): string | undefined {
  if (localAssets === undefined || declared === undefined) return undefined;
  if (f.resourceType === 'AWS::Glue::Job') {
    const loc = (declared['Command'] as Record<string, unknown> | undefined)?.['ScriptLocation'];
    const m = typeof loc === 'string' ? /^s3:\/\/[^/]+\/(.+)$/.exec(loc) : null;
    return m === null ? undefined : localAssets[m[1]!]?.sha256Hex;
  }
  if (f.resourceType === 'AWS::ElasticLoadBalancingV2::TrustStore') {
    const key = declared['CaCertificatesBundleS3Key'];
    return typeof key === 'string' ? localAssets[key]?.caBundleSha256 : undefined;
  }
  return undefined;
}

export interface AnnotateDeployedSourceOptions {
  localAssets?: LocalAssetHashes | undefined;
  fetch?: S3Sha256Fetcher;
}

export async function annotateDeployedSourceHashes(
  findings: Finding[],
  baseline: BaselineFile | undefined,
  resources: { logicalId: string; declared: Record<string, unknown> }[],
  region: string,
  opts: AnnotateDeployedSourceOptions = {}
): Promise<Finding[]> {
  const fetch = opts.fetch ?? fetchS3Sha256Base64;
  if (!baseline) return findings;
  const declaredByLogical = new Map(resources.map((r) => [r.logicalId, r.declared]));
  const voided = sourceRedeployedKeys(baseline, declaredByLogical);
  if (voided.size === 0) return findings;
  const jobs: { i: number; ref: S3ObjectRef }[] = [];
  const hashes = new Map<number, string>();
  findings.forEach((f, i) => {
    if (f.deployedSourceHash !== undefined) return;
    if (DEPLOYED_SOURCE_VERIFIABLE[f.resourceType] !== f.path) return;
    if (!voided.has(recordedKey(f))) return;
    const declared = declaredByLogical.get(f.logicalId);
    if (f.resourceType !== 'AWS::Lambda::Function') {
      const h = localAssetHash(f, declared, opts.localAssets);
      if (h !== undefined) hashes.set(i, h);
      return;
    }
    const ref = lambdaCodeS3Ref(declared);
    if (ref !== undefined) jobs.push({ i, ref });
  });
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < jobs.length) {
      const { i, ref } = jobs[next++]!;
      try {
        hashes.set(i, await fetch(ref, region));
      } catch {
        // unverifiable: leave unstamped
      }
    }
  };
  if (jobs.length > 0)
    await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, jobs.length) }, worker));
  if (hashes.size === 0) return findings;
  return findings.map((f, i) => {
    const h = hashes.get(i);
    return h === undefined ? f : { ...f, deployedSourceHash: h };
  });
}
