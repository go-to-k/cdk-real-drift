// Deletes dotted paths IN PLACE; '*' matches any array element or key.
export function deepStripPaths(obj: Record<string, unknown>, paths: readonly string[]): void {
  for (const p of paths) stripPath(obj, p.split('.'));
}

function stripPath(node: unknown, segs: string[]): void {
  if (node === null || typeof node !== 'object') return;
  const [head, ...rest] = segs;
  if (head === undefined) return;
  const container = node as Record<string, unknown>;
  const keys =
    head === '*'
      ? Array.isArray(node)
        ? node.map((_, i) => String(i))
        : Object.keys(container)
      : [head];
  for (const k of keys) {
    if (rest.length === 0) {
      if (!Array.isArray(node)) delete container[k];
    } else {
      stripPath(container[k], rest);
    }
  }
}
