export interface PropertyDrift {
  path: string;
  stateValue: unknown;
  awsValue: unknown;
}

export function calculateResourceDrift(
  stateProperties: Record<string, unknown>,
  awsProperties: Record<string, unknown>,
  options?: { ignorePaths?: readonly string[] }
): PropertyDrift[] {
  const drifts: PropertyDrift[] = [];
  const ignore = options?.ignorePaths ?? [];
  for (const key of Object.keys(stateProperties)) {
    if (isIgnoredPath(key, ignore)) continue;
    diffAt(key, stateProperties[key], awsProperties[key], drifts, ignore);
  }
  return drifts;
}

function isIgnoredPath(path: string, ignorePaths: readonly string[]): boolean {
  for (const entry of ignorePaths) {
    if (path === entry || path.startsWith(`${entry}.`)) return true;
  }
  return false;
}

function diffAt(
  path: string,
  sv: unknown,
  av: unknown,
  out: PropertyDrift[],
  ignorePaths: readonly string[]
): void {
  if (deepEqual(sv, av)) return;
  if (isPlainObject(sv) && isPlainObject(av) && !Array.isArray(sv) && !Array.isArray(av)) {
    // Consumers re-split finding paths on `.`/`[`, so emit a map with such keys whole.
    if (hasPathUnsafeKey(sv) || hasPathUnsafeKey(av)) {
      out.push({ path, stateValue: sv, awsValue: av });
      return;
    }
    // With no shared keys, emit the whole object: a key-subset revert never removes live-only
    // keys, and AWS rejects a one-of field with both set.
    const svKeys = Object.keys(sv);
    if (svKeys.length > 0 && Object.keys(av).length > 0 && !svKeys.some((k) => k in av)) {
      out.push({ path, stateValue: sv, awsValue: av });
      return;
    }
    for (const key of Object.keys(sv)) {
      const childPath = `${path}.${key}`;
      if (isIgnoredPath(childPath, ignorePaths)) continue;
      diffAt(childPath, sv[key], (av as Record<string, unknown>)[key], out, ignorePaths);
    }
    return;
  }
  if (
    Array.isArray(sv) &&
    Array.isArray(av) &&
    sv.length === av.length &&
    sv.every(isPlainObject) &&
    av.every(isPlainObject)
  ) {
    for (let i = 0; i < sv.length; i++) diffAt(`${path}.${i}`, sv[i], av[i], out, ignorePaths);
    return;
  }
  out.push({ path, stateValue: sv, awsValue: av });
}

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return a === b;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((v, i) => deepEqual(v, b[i]));
  }
  const ao = a as Record<string, unknown>;
  const bo = b as Record<string, unknown>;
  const ak = Object.keys(ao);
  const bk = Object.keys(bo);
  if (ak.length !== bk.length) return false;
  for (const key of ak) {
    if (!Object.hasOwn(bo, key)) return false;
    if (!deepEqual(ao[key], bo[key])) return false;
  }
  return true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

const PATH_UNSAFE_KEY = /[.[\]]/;
function hasPathUnsafeKey(o: Record<string, unknown>): boolean {
  return Object.keys(o).some((k) => PATH_UNSAFE_KEY.test(k));
}
