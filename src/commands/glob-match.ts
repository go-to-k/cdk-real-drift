export function isGlob(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') {
      i++;
      continue;
    }
    if (s[i] === '*' || s[i] === '?') return true;
  }
  return false;
}

function collapseStars(pattern: string): string {
  let out = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '\\') {
      out += pattern.slice(i, i + 2);
      i += pattern[i + 1] === undefined ? 1 : 2;
    } else if (ch === '*') {
      out += '*';
      while (pattern[i] === '*') i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

export function globToRegExp(pattern: string): RegExp {
  let out = '^';
  // Collapse star runs first: `.*.*.*` backtracks catastrophically (ReDoS).
  const collapsed = collapseStars(pattern);
  for (let i = 0; i < collapsed.length; i++) {
    const ch = collapsed[i];
    if (ch === '\\') {
      const next = collapsed[i + 1] ?? '\\';
      out += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (collapsed[i + 1] !== undefined) i++;
    } else if (ch === '*') out += '.*';
    else if (ch === '?') out += '.';
    else out += (ch as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  out += '$';
  return new RegExp(out);
}

export function matchesGlob(pattern: string, name: string): boolean {
  return globToRegExp(pattern).test(name);
}

export function matchesPathGlob(pattern: string, target: string): boolean {
  let out = '^';
  let inBracket = false;
  const collapsed = collapseStars(pattern);
  for (let i = 0; i < collapsed.length; i++) {
    const ch = collapsed[i];
    if (ch === '\\') {
      const next = collapsed[i + 1] ?? '\\';
      out += next.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (collapsed[i + 1] !== undefined) i++;
    } else if (ch === '*') out += inBracket ? '[^\\]]*' : '[^.[/]*';
    else if (ch === '?') out += inBracket ? '[^\\]]' : '[^.[/]';
    else {
      if (ch === '[') inBracket = true;
      else if (ch === ']') inBracket = false;
      out += (ch as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  out += '$';
  return new RegExp(out).test(target);
}
