// Includes keys declared in EC2 TagSpecifications.
export const declaredTagKeys = (declared: unknown): ReadonlySet<string> => {
  const out = new Set<string>();
  const collect = (tags: unknown) => {
    if (!Array.isArray(tags)) return;
    for (const t of tags) {
      const k = (t as Record<string, unknown> | null | undefined)?.Key;
      if (typeof k === 'string') out.add(k);
    }
  };
  const d = declared as Record<string, unknown> | null | undefined;
  collect(d?.Tags);
  const specs = d?.TagSpecifications;
  if (Array.isArray(specs)) {
    for (const spec of specs) collect((spec as Record<string, unknown> | null | undefined)?.Tags);
  }
  return out;
};

// CFN propagates stack tags to resources (and EC2 TagSpecifications echoes): drop only exact
// key+value matches on keys the resource doesn't declare.
export const subtractPropagatedStackTags = (
  live: Record<string, unknown>,
  stackTags: Record<string, string>,
  declaredKeys: ReadonlySet<string>
): Record<string, unknown> => {
  if (Object.keys(stackTags).length === 0) return live;
  const keepTag = (t: unknown): boolean => {
    if (!t || typeof t !== 'object') return true;
    const key = (t as Record<string, unknown>).Key;
    const value = (t as Record<string, unknown>).Value;
    if (typeof key !== 'string') return true;
    if (declaredKeys.has(key)) return true;
    return !(key in stackTags && stackTags[key] === value);
  };
  let out = live;
  const tags = live.Tags;
  if (Array.isArray(tags)) {
    const filtered = tags.filter(keepTag);
    if (filtered.length !== tags.length) out = { ...out, Tags: filtered };
  }
  const specs = out.TagSpecifications;
  if (Array.isArray(specs)) {
    let changed = false;
    const filteredSpecs = specs
      .map((spec) => {
        const specTags = (spec as Record<string, unknown> | null | undefined)?.Tags;
        if (!Array.isArray(specTags)) return spec;
        const filtered = specTags.filter(keepTag);
        if (filtered.length === specTags.length) return spec;
        changed = true;
        return { ...(spec as Record<string, unknown>), Tags: filtered };
      })
      .filter((spec) => {
        const specTags = (spec as Record<string, unknown> | null | undefined)?.Tags;
        return !(Array.isArray(specTags) && specTags.length === 0);
      });
    if (changed || filteredSpecs.length !== specs.length) {
      out = { ...out };
      if (filteredSpecs.length === 0) delete out.TagSpecifications;
      else out.TagSpecifications = filteredSpecs;
    }
  }
  return out;
};
