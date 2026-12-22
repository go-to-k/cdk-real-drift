export interface MissingContextEntry {
  readonly key: string;
}

export interface CloudAssemblyLike {
  readonly manifest: { readonly missing?: readonly MissingContextEntry[] | undefined };
  readonly nestedAssemblies: readonly { readonly nestedAssembly: CloudAssemblyLike }[];
}

export function collectMissingRecursively(assembly: CloudAssemblyLike): MissingContextEntry[] {
  const out: MissingContextEntry[] = [...(assembly.manifest.missing ?? [])];
  for (const nested of assembly.nestedAssemblies) {
    out.push(...collectMissingRecursively(nested.nestedAssembly));
  }
  return out;
}

export function missingContextKeys(missing: readonly MissingContextEntry[] | undefined): string[] {
  if (!missing || missing.length === 0) return [];
  return [...new Set(missing.map((m) => m.key))].sort();
}

export function missingContextWarning(
  keys: string[],
  opts: { preDeploy?: boolean | undefined } = {}
): string | null {
  if (keys.length === 0) return null;
  const lead = `the CDK app synthesized with ${keys.length} unresolved context lookup(s): ${keys.join(', ')}`;
  const why =
    'CDK filled these with placeholder dummy values (e.g. vpc-12345), so the synthesized ' +
    'template does not reflect real infrastructure.';
  if (opts.preDeploy) {
    return (
      `${lead}\n${why}\n` +
      '(--pre-deploy) refusing: those placeholders are the DECLARED source, so every check ' +
      'would report fabricated declared drift and a revert would write the dummy values back ' +
      'to AWS. Provide the context (commit cdk.context.json, pass -c key=value, or deploy so ' +
      'the lookups resolve) and re-run.'
    );
  }
  return `${lead}\n${why}`;
}
