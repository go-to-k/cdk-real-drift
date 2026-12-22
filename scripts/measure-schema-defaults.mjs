import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/measure-schema-defaults.mjs <dir-of-cfn-schema-json>');
  console.error('(see the header comment for how to download the schema set)');
  process.exit(2);
}

let topTotal = 0;
let topDef = 0;
let allTotal = 0;
let allDef = 0;
let types = 0;
let typesWithAnyTopDefault = 0;

function walkProps(props) {
  if (!props || typeof props !== 'object') return;
  for (const node of Object.values(props)) {
    if (!node || typeof node !== 'object') continue;
    allTotal++;
    if ('default' in node) allDef++;
    if (node.properties && typeof node.properties === 'object') walkProps(node.properties);
    const items = node.items;
    if (items && typeof items === 'object' && items.properties) walkProps(items.properties);
  }
}

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  let schema;
  try {
    schema = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch {
    continue;
  }
  types++;
  const props = schema.properties ?? {};
  const defs = schema.definitions ?? {};

  const tt = Object.keys(props).length;
  const td = Object.values(props).filter(
    (v) => v && typeof v === 'object' && 'default' in v
  ).length;
  topTotal += tt;
  topDef += td;
  if (td > 0) typesWithAnyTopDefault++;

  walkProps(props);
  for (const dv of Object.values(defs)) {
    if (dv && typeof dv === 'object' && dv.properties) walkProps(dv.properties);
  }
}

const pct = (n, d) => (d === 0 ? '0.00' : ((100 * n) / d).toFixed(2));
console.log(`resource types analyzed:           ${types}`);
console.log(
  `types with >=1 top-level default:  ${typesWithAnyTopDefault}  (${pct(typesWithAnyTopDefault, types)}%)`
);
console.log(`TOP-LEVEL properties:              ${topTotal}`);
console.log(`  with a \`default\`:                ${topDef}  (${pct(topDef, topTotal)}%)`);
console.log(`ALL property nodes (incl. nested): ${allTotal}`);
console.log(`  with a \`default\`:                ${allDef}  (${pct(allDef, allTotal)}%)`);
