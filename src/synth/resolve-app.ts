import { existsSync, readFileSync } from 'node:fs';

// cdk.json may carry a UTF-8 BOM or be UTF-16 (Windows tooling); Node's utf8 read handles neither.
function decodeCdkJson(buf: Buffer): string {
  const encoding =
    buf[0] === 0xff && buf[1] === 0xfe
      ? 'utf-16le'
      : buf[0] === 0xfe && buf[1] === 0xff
        ? 'utf-16be'
        : 'utf-8';
  return new TextDecoder(encoding).decode(buf);
}

export function resolveApp(explicit: string | undefined): string | undefined {
  if (explicit) return explicit;
  // A missing cdk.json returns undefined; one that exists but cannot be read or parsed gets its
  // own error.
  if (!existsSync('cdk.json')) return undefined;
  let text: string;
  try {
    text = decodeCdkJson(readFileSync('cdk.json'));
  } catch (e) {
    throw new Error(`cdk.json exists but could not be read: ${(e as Error).message}`);
  }
  let json: { app?: unknown };
  try {
    json = JSON.parse(text) as { app?: unknown };
  } catch (e) {
    throw new Error(
      `cdk.json exists but is not valid JSON (an unsupported encoding or a syntax error?): ${(e as Error).message}`
    );
  }
  return typeof json.app === 'string' && json.app.length > 0 ? json.app : undefined;
}
