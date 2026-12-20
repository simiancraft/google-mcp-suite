// Read-only: what the built Sheets stdio bin serves at the base and at the head, over MCP.
// Each side is `node <checkout>/dist/sheets/index.js`, started with a throwaway config directory
// that holds a placeholder client secret and a placeholder token (no real credential, no network
// call: only initialize and tools/list are sent).
// Run: node served-surface.mjs <head checkout> <base checkout> <placeholder config dir> [out dir]
// Both checkouts must be built (`bun run build`).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const [head, base, configDir, outDir] = process.argv.slice(2);
if (!head || !base || !configDir) throw new Error('usage: <head> <base> <config dir> [out dir]');
const { Client } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const canon = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};

async function surface(checkout) {
  const transport = new StdioClientTransport({
    command: 'node',
    args: [`${checkout}/dist/sheets/index.js`],
    env: { PATH: process.env.PATH, GOOGLE_MCP_ACCOUNT: 'probe', GOOGLE_MCP_DIR: configDir },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'served-surface-probe', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  const tools = [];
  let cursor;
  do {
    const page = await client.listTools(cursor ? { cursor } : {});
    tools.push(...page.tools);
    cursor = page.nextCursor;
  } while (cursor);
  const out = {
    commit: execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim(),
    server: client.getServerVersion(),
    instructions: client.getInstructions(),
    tools,
  };
  await client.close();
  return out;
}

const b = await surface(base);
const h = await surface(head);
console.log('# The Sheets stdio bin over MCP: base and head');
console.log(`captured: ${new Date().toISOString()}`);
console.log(`base: ${b.commit}  server ${JSON.stringify(b.server)}`);
console.log(`head: ${h.commit}  server ${JSON.stringify(h.server)}`);

console.log('\n## A. tools/list inventory');
const bn = b.tools.map((t) => t.name);
const hn = h.tools.map((t) => t.name);
console.log(`base: ${bn.length} entries (${new Set(bn).size} distinct names)`);
console.log(`head: ${hn.length} entries (${new Set(hn).size} distinct names)`);
const added = hn.filter((n) => !bn.includes(n));
const removed = bn.filter((n) => !hn.includes(n));
console.log(`names only at the head: ${JSON.stringify(added)}`);
console.log(`names only at the base: ${JSON.stringify(removed)}`);
check('every wire name at the head is unique', new Set(hn).size === hn.length);
check('the head adds exactly one name, rest_get_spreadsheet, and removes none', canon(added) === '["rest_get_spreadsheet"]' && removed.length === 0);
check('get_spreadsheet is listed exactly once at the base and exactly once at the head', bn.filter((n) => n === 'get_spreadsheet').length === 1 && hn.filter((n) => n === 'get_spreadsheet').length === 1);
check('rest_get_spreadsheet is listed exactly once at the head', hn.filter((n) => n === 'rest_get_spreadsheet').length === 1);
console.log(`position in the head list: get_spreadsheet ${hn.indexOf('get_spreadsheet') + 1}, update_spreadsheet ${hn.indexOf('update_spreadsheet') + 1}, rest_get_spreadsheet ${hn.indexOf('rest_get_spreadsheet') + 1}, of ${hn.length}`);
console.log(`position in the base list: update_spreadsheet ${bn.indexOf('update_spreadsheet') + 1}, get_spreadsheet ${bn.indexOf('get_spreadsheet') + 1}, of ${bn.length}`);

console.log('\n## B. The former contract: get_spreadsheet at the base against rest_get_spreadsheet at the head');
const byName = (tools) => new Map(tools.map((t) => [t.name, t]));
const bb = byName(b.tools);
const hb = byName(h.tools);
const former = bb.get('get_spreadsheet');
const renamed = hb.get('rest_get_spreadsheet');
const { name: _fn, ...formerRest } = former;
const { name: _rn, ...renamedRest } = renamed;
for (const member of [...new Set([...Object.keys(formerRest), ...Object.keys(renamedRest)])].sort()) {
  const same = canon(formerRest[member]) === canon(renamedRest[member]);
  console.log(`${same ? "SAME  " : "DIFFER"} ${member}: sha256 of canonical JSON ${sha256(canon(formerRest[member]) ?? '')} (base) ${sha256(canon(renamedRest[member]) ?? '')} (head)`);
}
check('description, annotations, _meta, inputSchema, and outputSchema are identical; only the name differs', canon(formerRest) === canon(renamedRest));
console.log(`annotations: ${JSON.stringify(renamed.annotations)}`);
console.log(`_meta: ${JSON.stringify(renamed._meta)}`);
console.log(`input properties: ${JSON.stringify(Object.keys(renamed.inputSchema.properties))}; required ${JSON.stringify(renamed.inputSchema.required)}; additionalProperties ${JSON.stringify(renamed.inputSchema.additionalProperties)}`);

console.log('\n## C. Every other base entry, compared whole with the head entry of the same name');
const others = b.tools.filter((t) => t.name !== 'get_spreadsheet');
const changed = others.filter((t) => canon(t) !== canon(hb.get(t.name)));
console.log(`entries compared (every member): ${others.length}`);
console.log(`entries that differ: ${changed.length} ${JSON.stringify(changed.map((t) => t.name))}`);
// A differing entry is walked member by member; each differing leaf is printed.
const leaves = [];
const walk = (a, c, path) => {
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
  if (isObject(a) && isObject(c)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(c)])].sort()) walk(a[key], c[key], `${path}.${key}`);
  } else if (canon(a) !== canon(c)) leaves.push({ path, base: a, head: c });
};
for (const t of changed) walk(t, hb.get(t.name), t.name);
let onlyRename = true;
for (const leaf of leaves) {
  const isText = typeof leaf.base === 'string' && typeof leaf.head === 'string';
  const undone = isText && leaf.head.replaceAll('rest_get_spreadsheet', 'get_spreadsheet') === leaf.base;
  if (!undone) onlyRename = false;
  const count = isText ? leaf.head.split('rest_get_spreadsheet').length - 1 : 0;
  console.log(`  ${leaf.path}: ${isText ? `text; the head names rest_get_spreadsheet ${count} time(s); replacing it with get_spreadsheet gives the base text: ${undone}` : `base ${canon(leaf.base)} head ${canon(leaf.head)}`}`);
}
check('every difference is a description text in which the method is now named rest_get_spreadsheet, and nothing else', leaves.length > 0 && onlyRename);
const pointsAtMethod = h.tools.filter((t) => t.name !== 'get_spreadsheet' && /(^|[^_a-z])get_spreadsheet(?!_by_data_filter)/.test(canon({ d: t.description, i: t.inputSchema, o: t.outputSchema })));
console.log(`head entries other than the tool whose description or schema texts still say bare get_spreadsheet: ${JSON.stringify(pointsAtMethod.map((t) => t.name))}`);

console.log('\n## D. Hint sets over the whole list');
const set = (tools, hint, value) => tools.filter((t) => t.annotations?.[hint] === value).map((t) => t.name);
for (const [label, hint, value] of [['read-only', 'readOnlyHint', true], ['destructive', 'destructiveHint', true], ['not idempotent', 'idempotentHint', false], ['open-world', 'openWorldHint', true]]) {
  const bs = set(b.tools, hint, value);
  const hs = set(h.tools, hint, value);
  console.log(`${label}: base ${bs.length}, head ${hs.length}; only at the head: ${JSON.stringify(hs.filter((n) => !bs.includes(n)))}; only at the base: ${JSON.stringify(bs.filter((n) => !hs.includes(n)))}`);
}
check('every head entry carries all four hints as booleans', h.tools.every((t) => ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'].every((k) => typeof t.annotations?.[k] === 'boolean')));
check('the open-world entries at the head are exactly get_spreadsheet and update_spreadsheet', canon(set(h.tools, 'openWorldHint', true).sort()) === '["get_spreadsheet","update_spreadsheet"]');

console.log('\n## E. get_spreadsheet as served at the head');
const g = hb.get('get_spreadsheet');
console.log(JSON.stringify(g, null, 2));
console.log('\nget_spreadsheet as served at the base (the entry now served as rest_get_spreadsheet), schemas and description by size:');
console.log(JSON.stringify({ name: former.name, annotations: former.annotations, _meta: former._meta, description: `(${former.description.length} characters, sha256 ${sha256(former.description)})`, inputSchema: former.inputSchema, outputSchema: `(${canon(former.outputSchema).length} characters of canonical JSON, sha256 ${sha256(canon(former.outputSchema))})` }, null, 2));

console.log('\n## F. Served instructions (initialize result)');
console.log(`base: ${b.instructions.length} characters, sha256 ${sha256(b.instructions)}`);
console.log(`head: ${h.instructions.length} characters, sha256 ${sha256(h.instructions)}`);
// The instructions are one long line; compare sentence by sentence.
const sentences = (text) => text.split(/(?<=[.:;]) (?=[A-Z"'`a-z])/);
const bs = sentences(b.instructions);
const hs = sentences(h.instructions);
console.log('sentences only at the base are marked -, only at the head +:');
for (const s of bs.filter((x) => !hs.includes(x))) console.log(`  - ${s}`);
for (const s of hs.filter((x) => !bs.includes(x))) console.log(`  + ${s}`);
console.log(`sentences in common: ${hs.filter((x) => bs.includes(x)).length}`);
const bare = h.instructions.match(/(^|[^_a-z])get_spreadsheet(?!_by_data_filter)/g) ?? [];
console.log(`bare get_spreadsheet in the head instructions: ${bare.length} time(s); rest_get_spreadsheet: ${h.instructions.split('rest_get_spreadsheet').length - 1} time(s)`);

if (outDir) {
  writeFileSync(`${outDir}/head-tools-list.json`, `${JSON.stringify({ commit: h.commit, tools: h.tools }, null, 2)}\n`);
  writeFileSync(`${outDir}/head-get-spreadsheet-definition.json`, `${JSON.stringify(g, null, 2)}\n`);
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
