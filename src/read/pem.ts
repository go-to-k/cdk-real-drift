import { createHash } from 'node:crypto';

// CA bundle hash is order- and wrapping-insensitive; undefined without a CERTIFICATE block, so a
// bad fetch is never recorded.
export function hashCaBundle(pem: unknown): string | undefined {
  if (typeof pem !== 'string') return undefined;
  const bodies: string[] = [];
  const re = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g;
  for (let m = re.exec(pem); m !== null; m = re.exec(pem)) {
    const body = (m[1] ?? '').replace(/\s+/g, '');
    if (body.length > 0) bodies.push(body);
  }
  if (bodies.length === 0) return undefined;
  bodies.sort();
  return createHash('sha256').update(bodies.join('\n')).digest('hex');
}

export function sha256Hex(bytes: Uint8Array | undefined): string | undefined {
  if (bytes === undefined || bytes.length === 0) return undefined;
  return createHash('sha256').update(bytes).digest('hex');
}
