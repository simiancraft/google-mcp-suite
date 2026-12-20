// Read-only probe: for one checkout, list the open input object nodes of every
// served operation two ways. (1) the checkout's own nonStrictObjectPaths; (2) an
// independent JSON Schema census that walks schema positions only and also
// counts object nodes typed as a list or carrying no `type`.
// Usage: bun open-input-census.ts <checkout root>
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw new Error('usage: bun open-input-census.ts <checkout root>');
const services = ['calendar', 'chat', 'docs', 'drive', 'gmail', 'photos', 'sheets', 'slides', 'tasks'];

const { toolDefinitions } = await import(join(root, 'src/lib/server.ts'));
const { nonStrictObjectPaths } = await import(join(root, 'src/lib/testing/surface-pins.ts'));

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

const OBJECT_KEYWORDS = ['properties', 'additionalProperties', 'patternProperties', 'propertyNames', 'required'];
const SINGLE = ['items', 'additionalProperties', 'not', 'if', 'then', 'else', 'contains', 'propertyNames'];
const LIST = ['anyOf', 'oneOf', 'allOf', 'prefixItems'];
const MAP = ['properties', 'patternProperties', '$defs', 'definitions'];

type Finding = { path: string; kind: 'type-object' | 'type-list' | 'untyped'; node: Json };

/** Every object-accepting schema node that is not additionalProperties: false. */
function census(node: unknown, path: string): Finding[] {
  if (!isObj(node)) return [];
  const type = node['type'];
  const kind =
    type === 'object'
      ? 'type-object'
      : Array.isArray(type) && type.includes('object')
        ? 'type-list'
        : type === undefined && OBJECT_KEYWORDS.some((k) => k in node)
          ? 'untyped'
          : undefined;
  const own: Finding[] =
    kind !== undefined && node['additionalProperties'] !== false ? [{ path, kind, node }] : [];
  const below: Finding[] = [];
  for (const key of SINGLE) below.push(...census(node[key], `${path}.${key}`));
  for (const key of LIST) {
    const list = node[key];
    if (Array.isArray(list)) list.forEach((child, i) => below.push(...census(child, `${path}.${key}.${i}`)));
  }
  for (const key of MAP) {
    const map = node[key];
    if (isObj(map)) for (const [name, child] of Object.entries(map)) below.push(...census(child, `${path}.${key}.${name}`));
  }
  return own.concat(below);
}

let operationsTotal = 0;
const walker: string[] = [];
const independent: Finding[] = [];
let refs = 0;
for (const service of services) {
  const operations: Record<string, unknown> = {};
  for (const group of ['tools', 'methods']) {
    const file = join(root, 'src', service, group, 'registry.ts');
    if (!existsSync(file)) continue;
    Object.assign(operations, (await import(file))[group]);
  }
  const defs = toolDefinitions(operations) as { name: string; inputSchema: unknown }[];
  operationsTotal += defs.length;
  const own = defs.flatMap((d) => nonStrictObjectPaths(d.inputSchema, d.name) as string[]);
  const mine = defs.flatMap((d) => census(d.inputSchema, d.name));
  refs += defs.filter((d) => JSON.stringify(d.inputSchema).includes('"$ref"')).length;
  walker.push(...own.map((p) => `${service}: ${p}`));
  independent.push(...mine.map((f) => ({ ...f, path: `${service}: ${f.path}` })));
  console.log(`${service.padEnd(9)} operations=${String(defs.length).padStart(3)}  walker=${own.length}  census=${mine.length}`);
}

console.log(`\ntotal operations: ${operationsTotal}`);
console.log(`input schemas using $ref: ${refs}`);
console.log(`\nopen input object nodes reported by this checkout's nonStrictObjectPaths: ${walker.length}`);
for (const p of walker.sort()) console.log(`  ${p}`);
console.log(`\nopen input object nodes found by the independent census: ${independent.length}`);
for (const f of independent.sort((a, b) => a.path.localeCompare(b.path))) {
  const { description: _d, ...shown } = f.node;
  console.log(`  ${f.path}  [${f.kind}]\n      ${JSON.stringify(shown)}`);
}
const kinds = independent.filter((f) => f.kind !== 'type-object').length;
console.log(`\ncensus nodes typed as a list or untyped (invisible to a type === 'object' walk): ${kinds}`);
const census_paths = independent.map((f) => f.path).sort();
const same = JSON.stringify(census_paths) === JSON.stringify([...walker].sort());
console.log(`walker list equals census list: ${same}`);
