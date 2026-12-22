import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args.length === 0) {
  console.error(
    'usage: node scripts/scan-uniqueitems.mjs <dir-of-cfn-schema-json> | <Type::Name>...'
  );
  console.error('(see the header comment for how to download the schema set)');
  process.exit(2);
}

const SCALAR = new Set(['string', 'integer', 'number', 'boolean']);
const MAX_DEPTH = 40;

function resolve(node, defs, seen) {
  if (node && typeof node === 'object' && typeof node.$ref === 'string') {
    const name = node.$ref.split('/').pop();
    if (seen.has(name)) return {};
    return resolve(defs[name] ?? {}, defs, new Set(seen).add(name));
  }
  return node;
}

// The node budget is required: recursive `$ref`s branch exponentially, so the depth cap alone may
// not terminate.
function scan(schema) {
  const defs = schema.definitions ?? {};
  const hits = [];
  let budget = 200000;
  const walk = (node, path, seen, depth) => {
    if (depth > MAX_DEPTH || --budget < 0) return;
    const n = resolve(node, defs, seen);
    if (!n || typeof n !== 'object') return;
    if (n.type === 'object' && n.properties) {
      for (const [k, v] of Object.entries(n.properties)) walk(v, [...path, k], seen, depth + 1);
    } else if (n.type === 'array') {
      const items = resolve(n.items ?? {}, defs, seen);
      const scalar = SCALAR.has(items.type);
      if (n.uniqueItems === true && n.insertionOrder !== false && scalar) {
        hits.push({
          path: path.join('.'),
          itemType: items.type,
          insertionOrder: n.insertionOrder === undefined ? 'absent' : String(n.insertionOrder),
          maxItems: n.maxItems,
        });
      }
      if (items.type === 'object' && items.properties) {
        for (const [k, v] of Object.entries(items.properties))
          walk(v, [...path, '*', k], seen, depth + 1);
      }
    }
  };
  for (const [k, v] of Object.entries(schema.properties ?? {})) walk(v, [k], new Set(), 0);
  return hits;
}

function* sources() {
  if (
    args.length === 1 &&
    (() => {
      try {
        return statSync(args[0]).isDirectory();
      } catch {
        return false;
      }
    })()
  ) {
    for (const f of readdirSync(args[0])
      .filter((x) => x.endsWith('.json'))
      .sort()) {
      let schema;
      try {
        schema = JSON.parse(readFileSync(join(args[0], f), 'utf8'));
      } catch {
        continue;
      }
      yield [schema.typeName ?? f.replace(/\.json$/, ''), schema];
    }
    return;
  }
  for (const t of args) {
    let out;
    try {
      out = execFileSync(
        'aws',
        [
          'cloudformation',
          'describe-type',
          '--type',
          'RESOURCE',
          '--type-name',
          t,
          '--query',
          'Schema',
          '--output',
          'text',
        ],
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
      );
    } catch {
      console.log(`[ERR]  ${t}: describe-type failed (throttling / unknown type / no creds)`);
      continue;
    }
    yield [t, JSON.parse(out)];
  }
}

let typesScanned = 0;
let typesWithHits = 0;
let totalHits = 0;
for (const [type, schema] of sources()) {
  typesScanned++;
  const hits = scan(schema);
  if (hits.length === 0) continue;
  typesWithHits++;
  totalHits += hits.length;
  console.log(`\n${type}`);
  for (const h of hits) {
    const cap = h.maxItems === 1 ? '  [maxItems:1 -> cannot reorder]' : '';
    console.log(`    ${h.path}  <${h.itemType}>  insertionOrder=${h.insertionOrder}${cap}`);
  }
}
console.log(
  `\n-- ${totalHits} uniqueItems scalar-array path(s) across ${typesWithHits}/${typesScanned} type(s) lack insertionOrder:false --`
);
console.log(
  'triage each per the header: id-like/AZ/method element sets are auto-folded; non-id-like sets may need an UNORDERED_ARRAY_PROPS entry.'
);
