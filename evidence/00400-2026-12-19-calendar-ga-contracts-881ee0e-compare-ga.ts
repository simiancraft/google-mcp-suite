// Compare the suite's registered Calendar tool schemas (as emitted on the
// wire by z.toJSONSchema, the call src/lib/server.ts makes) with the field
// tables parsed from Google's GA MCP tool pages.
//
// Run from the repository root:  bun compare-ga.ts <ga.json>
// It reads only; it calls no handler and no network.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { tools } from './src/calendar/tools/registry.js';

type GaField = {
  name: string; repeated: boolean; type: string; ref: string | null;
  required: boolean; deprecated: boolean; outputOnly: boolean; values: string[]; desc: string;
};
type GaPart = { root: string; messages: Record<string, GaField[]>; enums: Record<string, string[]> };
type Ga = Record<string, { annotations: Record<string, boolean>; input: GaPart; output: GaPart }>;
type Json = Record<string, unknown>;

const ga = JSON.parse(readFileSync(process.argv[2] ?? 'ga.json', 'utf8')) as Ga;

/** A wire-schema node flattened: union members merged, arrays unwrapped. */
type Flat = { types: Set<string>; desc?: string; props: Record<string, Json>; required: Set<string>; values: Set<string>; isArray: boolean; deprecated: boolean; dflt: unknown; hasProps: boolean };

function flatten(node: Json, root: Json, into?: Flat): Flat {
  const flat: Flat = into ?? { types: new Set(), props: {}, required: new Set(), values: new Set(), isArray: false, deprecated: false, dflt: undefined, hasProps: false };
  let n = node;
  while (typeof n.$ref === 'string') {
    const key = n.$ref.replace('#/$defs/', '');
    n = { ...((root.$defs as Record<string, Json>)[key] as Json), ...Object.fromEntries(Object.entries(n).filter(([k]) => k !== '$ref')) };
  }
  if (n.deprecated === true) flat.deprecated = true;
  if (typeof n.type === 'string' && n.type !== 'null' && n.type !== 'array') flat.types.add(n.type === 'number' ? 'number' : n.type);
  if (typeof n.description === 'string' && flat.desc === undefined) flat.desc = n.description;
  if ('default' in n) flat.dflt = n.default;
  if (n.type === 'array' && n.items) { flat.isArray = true; flatten(n.items as Json, root, flat); }
  if (n.properties) {
    flat.hasProps = true;
    for (const [k, v] of Object.entries(n.properties as Record<string, Json>)) flat.props[k] = v;
    for (const r of (n.required as string[] | undefined) ?? []) flat.required.add(r);
  }
  for (const v of (n.enum as unknown[] | undefined) ?? []) flat.values.add(String(v));
  if ('const' in n) flat.values.add(String(n.const));
  for (const key of ['anyOf', 'oneOf', 'allOf'])
    for (const member of (n[key] as Json[] | undefined) ?? []) flatten(member, root, flat);
  return flat;
}

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function compare(part: GaPart, message: string, node: Json, root: Json, path: string, io: 'input' | 'output', rows: string[], defaults: string[]): void {
  const fields = part.messages[message];
  if (!fields) { rows.push(`| \`${path}\` | parser | GA message ${message} has no field table | |`); return; }
  const flat = flatten(node, root);
  const gaNames = fields.map((f) => f.name);
  for (const name of Object.keys(flat.props))
    if (!gaNames.includes(name)) rows.push(`| \`${path}${name}\` | field | absent | present |`);
  for (const f of fields) {
    const at = `${path}${f.name}`;
    const local = flat.props[f.name];
    if (!local) { rows.push(`| \`${at}\` | field | present${f.deprecated ? ' (deprecated)' : ''} | absent |`); continue; }
    const lf = flatten(local, root);
    if (f.repeated !== lf.isArray) rows.push(`| \`${at}\` | repeated | ${f.repeated} | ${lf.isArray} |`);
    if (io === 'input' && f.required !== flat.required.has(f.name)) rows.push(`| \`${at}\` | required | ${f.required} | ${flat.required.has(f.name)} |`);
    if (f.deprecated !== lf.deprecated) rows.push(`| \`${at}\` | deprecated | ${f.deprecated} | ${lf.deprecated} |`);
    const want = f.type === 'enum' ? 'string' : f.type;
    const have = [...lf.types].map((t) => (t === 'integer' && want === 'number' ? 'number' : t));
    if (!(have.length === 1 && (have[0] === want || (want === 'integer' && have[0] === 'number'))))
      rows.push(`| \`${at}\` | type | ${f.type} | ${[...lf.types].join(' or ') || '(none)'} |`);
    const gaValues = f.type === 'enum' && f.ref ? (part.enums[f.ref] ?? []) : f.values;
    const localValues = [...lf.values];
    if ((gaValues.length > 0 || localValues.length > 0) && !same(gaValues, localValues))
      rows.push(`| \`${at}\` | ${f.type === 'enum' ? 'enum values' : 'values (GA types it string and lists them in prose)'} | ${gaValues.join(', ') || '(free string)'} | ${localValues.join(', ') || '(free string)'} |`);
    const gaDefault = /Default:? ([^.]+)\.|\(default ([^,)]+)/.exec(f.desc);
    if (io === 'input' && gaDefault)
      defaults.push(`| \`${at}\` | ${gaDefault[1] ?? gaDefault[2]} | ${lf.dflt === undefined ? '(no `default` keyword)' : JSON.stringify(lf.dflt)} | ${(lf.desc ?? '').replace(/\|/g, '/')} |`);
    if (f.type === 'object' && f.ref) {
      if (lf.hasProps) compare(part, f.ref, local, root, `${at}${f.repeated ? '[]' : ''}.`, io, rows, defaults);
      else rows.push(`| \`${at}\` | shape | object (${f.ref}) | no declared properties |`);
    }
  }
}

const order = ['get_event', 'delete_event', 'respond_to_event', 'list_calendars', 'create_event', 'update_event', 'list_events', 'suggest_time'] as const;
const eventRows = new Map<string, string>();
const lines: string[] = [];
let total = 0;
for (const name of order) {
  const op = tools[name];
  const page = ga[name];
  const input = z.toJSONSchema(op.schema.input, { io: 'input' }) as Json;
  const output = z.toJSONSchema(op.schema.output, { io: 'output' }) as Json;
  lines.push(`## ${name}`, '', `Page: ${op.source}`, '');
  const hints = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'] as const;
  const hintDiff = hints.filter((h) => page.annotations[h] !== op.annotations[h]);
  lines.push(`Annotations: ${hintDiff.length === 0 ? 'equal' : `DIFFER on ${hintDiff.join(', ')}`} (${hints.map((h) => `${h}=${op.annotations[h]}`).join(', ')})`, '');
  for (const io of ['input', 'output'] as const) {
    const rows: string[] = [];
    const defaults: string[] = [];
    compare(page[io], page[io].root, io === 'input' ? input : output, io === 'input' ? input : output, '', io, rows, defaults);
    total += rows.length;
    const key = rows.join('\n');
    lines.push(`### ${io} (${page[io].root}): ${rows.length} difference${rows.length === 1 ? '' : 's'}`, '');
    if (defaults.length > 0)
      lines.push('Defaults the page states, beside what the suite declares for the same input:', '', '| Path | GA default | Suite `default` | Suite description |', '|---|---|---|---|', ...defaults, '');
    if (rows.length === 0) continue;
    if (io === 'output' && page.output.root === 'Event' && eventRows.has(key)) {
      lines.push(`The same ${rows.length} rows as ${eventRows.get(key)} (the shared Event).`, '');
      continue;
    }
    if (io === 'output' && page.output.root === 'Event') eventRows.set(key, name);
    lines.push('| Path | Aspect | GA page | Suite wire schema |', '|---|---|---|---|', ...rows, '');
  }
}
lines.push(`Total difference rows: ${total}`);
console.log(lines.join('\n'));
