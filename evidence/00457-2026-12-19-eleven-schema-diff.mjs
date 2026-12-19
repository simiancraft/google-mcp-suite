// usage: node 00457-2026-12-19-eleven-schema-diff.mjs <base-tools-list.json> <head-tools-list.json>
// Flattens each of the eleven operations' wire JSON Schemas (input and output) to
// "path: type [required] [constraints]" lines and prints base and head side by side as a unified listing.
import { readFileSync } from 'node:fs';
const ELEVEN = ['get_message','get_draft','send_message','update_draft','update_label','create_filter','list_filters','trash_message','trash_thread','untrash_message','untrash_thread'];
const [base, head] = process.argv.slice(2).map((f) => JSON.parse(readFileSync(f, 'utf8')));
const KEYS = ['default','enum','const','minimum','maximum','exclusiveMinimum','minLength','maxLength','minItems','maxItems','pattern','format','additionalProperties'];
function flatten(schema, root) {
  const out = [];
  const walk = (s, path, required, seen) => {
    if (s.$ref) {
      const name = s.$ref.split('/').pop();
      if (seen.includes(name)) { out.push(`${path}: <recursive ${name}>${required ? ' [required]' : ''}`); return; }
      return walk((root.$defs ?? root.definitions)[name], path, required, [...seen, name]);
    }
    const alts = s.anyOf ?? s.oneOf;
    if (alts) { alts.forEach((a, i) => walk(a, `${path}<alt${i + 1}>`, required, seen)); return; }
    const type = Array.isArray(s.type) ? s.type.join('|') : (s.type ?? (s.enum ? 'enum' : s.const !== undefined ? 'const' : 'any'));
    const cons = KEYS.filter((k) => s[k] !== undefined && !(k === 'additionalProperties' && typeof s[k] === 'object')).map((k) => `${k}=${JSON.stringify(s[k])}`);
    if (path) out.push(`${path}: ${type}${required ? ' [required]' : ''}${cons.length ? ` {${cons.join(', ')}}` : ''}`);
    if (s.properties) for (const [k, v] of Object.entries(s.properties)) walk(v, path ? `${path}.${k}` : k, (s.required ?? []).includes(k), seen);
    if (s.items) walk(s.items, `${path}[]`, false, seen);
    if (s.additionalProperties && typeof s.additionalProperties === 'object') walk(s.additionalProperties, `${path}{*}`, false, seen);
  };
  walk(schema, '', false, []);
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'object') out.unshift(`(root additionalProperties=${schema.additionalProperties})`);
  return out;
}
function diff(a, b) {
  const lines = [];
  const setA = new Set(a), setB = new Set(b);
  for (const l of a) lines.push(`${setB.has(l) ? ' ' : '-'} ${l}`);
  for (const l of b) if (!setA.has(l)) lines.push(`+ ${l}`);
  return lines;
}
console.log(`# Wire schema of the eleven switched Gmail operations: base ${base.commit} (-) vs head ${head.commit} (+)`);
console.log('# Source: tools/list over stdio from dist/gmail/index.js at each commit. A leading space means the line is identical in both.\n');
for (const name of ELEVEN) {
  const b = base.tools.find((t) => t.name === name), h = head.tools.find((t) => t.name === name);
  console.log(`## ${name}`);
  for (const io of ['inputSchema', 'outputSchema']) {
    console.log(`### ${io}`);
    console.log(diff(flatten(b[io], b[io]), flatten(h[io], h[io])).join('\n') || '(no fields)');
  }
  console.log();
}
