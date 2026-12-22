import { readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { hashCaBundle, sha256Hex } from '../read/pem.js';

export interface LocalAssetHash {
  sha256Hex: string;
  caBundleSha256?: string;
}
export type LocalAssetHashes = Record<string, LocalAssetHash>;

const MAX_ASSET_BYTES = 16 * 1024 * 1024;

interface AssetManifestFile {
  source?: { path?: unknown; packaging?: unknown };
  destinations?: Record<string, { objectKey?: unknown }>;
}

export function localFileAssetHashes(manifestFiles: string[]): LocalAssetHashes {
  const out: LocalAssetHashes = {};
  for (const manifestFile of manifestFiles) {
    let files: Record<string, AssetManifestFile>;
    try {
      files =
        (JSON.parse(readFileSync(manifestFile, 'utf8')) as { files?: typeof files }).files ?? {};
    } catch {
      continue;
    }
    for (const asset of Object.values(files)) {
      const { path, packaging } = asset.source ?? {};
      if (typeof path !== 'string' || (packaging !== undefined && packaging !== 'file')) continue;
      const abs = isAbsolute(path) ? path : join(dirname(manifestFile), path);
      let bytes: Buffer;
      try {
        if (statSync(abs).size > MAX_ASSET_BYTES) continue;
        bytes = readFileSync(abs);
      } catch {
        continue;
      }
      const hex = sha256Hex(bytes);
      if (hex === undefined) continue;
      const ca = hashCaBundle(bytes.toString('utf8'));
      const hash: LocalAssetHash = {
        sha256Hex: hex,
        ...(ca !== undefined && { caBundleSha256: ca }),
      };
      for (const d of Object.values(asset.destinations ?? {}))
        if (typeof d.objectKey === 'string') out[d.objectKey] = hash;
    }
  }
  return out;
}

export function assetManifestFilesOf(stack: { dependencies?: readonly unknown[] }): string[] {
  const out: string[] = [];
  for (const d of stack.dependencies ?? []) {
    const file = (d as { file?: unknown; manifest?: { type?: unknown } }).file;
    const type = (d as { manifest?: { type?: unknown } }).manifest?.type;
    if (typeof file === 'string' && type === 'cdk:asset-manifest') out.push(file);
  }
  return out;
}
