// Read-only: what the built Sheets stdio bin serves at the base and at the head, over MCP.
// Each side is `node <checkout>/dist/sheets/index.js`, started with a throwaway config directory
// that holds a placeholder client secret and a placeholder token (no real credential, no network
// call: only initialize and tools/list are sent).
// Run: node served-surface.mjs <head checkout> <base checkout> <placeholder config dir> [out dir]
// Both checkouts must be built (`bun run build`).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [head, base, configDir, outDir] = process.argv.slice(2);
if (!head || !base || !configDir) throw new Error('usage: <head> <base> <config dir> [out dir]');
const { Client } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const canon = (value) => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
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
  const out = { commit: execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim(), server: client.getServerVersion(), instructions: client.getInstructions(), tools };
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
check('the head adds exactly one name, update_spreadsheet, and removes none', canon(added) === '["update_spreadsheet"]' && removed.length === 0);
check('update_spreadsheet is listed exactly once at the head', hn.filter((n) => n === 'update_spreadsheet').length === 1);
check('update_spreadsheet is not listed at the base', !bn.includes('update_spreadsheet'));
console.log(`position of update_spreadsheet in the head list: ${hn.indexOf('update_spreadsheet') + 1} of ${hn.length}`);
check('the other names keep their base order', canon(hn.filter((n) => n !== 'update_spreadsheet')) === canon(bn));

console.log('\n## B. Every base entry, compared whole with the head entry of the same name');
const byName = (tools) => new Map(tools.map((t) => [t.name, t]));
const hb = byName(h.tools);
const changed = b.tools.filter((t) => canon(t) !== canon(hb.get(t.name)));
console.log(`entries compared (name, description, annotations, _meta, inputSchema, outputSchema, any other member): ${b.tools.length}`);
console.log(`entries that differ: ${changed.length}${changed.length ? ` ${JSON.stringify(changed.map((t) => t.name))}` : ''}`);
const rest = h.tools.filter((t) => t.name !== 'update_spreadsheet');
console.log(`sha256 of the base list, canonical JSON: ${sha256(canon(b.tools))}`);
console.log(`sha256 of the head list without update_spreadsheet, canonical JSON: ${sha256(canon(rest))}`);
check('all base entries are identical at the head', changed.length === 0 && canon(b.tools) === canon(rest));

console.log('\n## C. Hint sets over the whole list');
const set = (tools, hint, value) => tools.filter((t) => t.annotations?.[hint] === value).map((t) => t.name);
for (const [label, hint, value] of [['read-only', 'readOnlyHint', true], ['destructive', 'destructiveHint', true], ['not idempotent', 'idempotentHint', false], ['open-world', 'openWorldHint', true]]) {
  const bs = set(b.tools, hint, value);
  const hs = set(h.tools, hint, value);
  console.log(`${label}: base ${bs.length}, head ${hs.length}; only at the head: ${JSON.stringify(hs.filter((n) => !bs.includes(n)))}; only at the base: ${JSON.stringify(bs.filter((n) => !hs.includes(n)))}`);
}
check('every head entry carries all four hints as booleans', h.tools.every((t) => ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'].every((k) => typeof t.annotations?.[k] === 'boolean')));

console.log('\n## D. update_spreadsheet as served at the head');
const u = hb.get('update_spreadsheet');
console.log(`description: ${u.description.length} characters, ${u.description.split('\n').length} lines, sha256 ${sha256(u.description)}`);
console.log(JSON.stringify({ ...u, description: `(${u.description.length} characters)` }, null, 2));

console.log('\n## E. duplicate_sheet as served at the head (identical at the base, section B)');
console.log(JSON.stringify(hb.get('duplicate_sheet'), null, 2));

console.log('\n## F. Served instructions (initialize result)');
console.log(`base: ${b.instructions.length} characters, sha256 ${sha256(b.instructions)}`);
console.log(`head: ${h.instructions.length} characters, sha256 ${sha256(h.instructions)}`);
// The instructions are one long line; compare sentence by sentence.
const sentences = (text) => text.split(/(?<=[.:]) (?=[A-Z"'`a-z])/);
const bs = sentences(b.instructions);
const hs = sentences(h.instructions);
console.log('sentences only at the base are marked -, only at the head +:');
for (const s of bs.filter((x) => !hs.includes(x))) console.log(`  - ${s}`);
for (const s of hs.filter((x) => !bs.includes(x))) console.log(`  + ${s}`);
console.log(`sentences in common: ${hs.filter((x) => bs.includes(x)).length}`);

if (outDir) {
  writeFileSync(`${outDir}/head-tools-list.json`, `${JSON.stringify({ commit: h.commit, tools: h.tools }, null, 2)}\n`);
  writeFileSync(`${outDir}/head-update-spreadsheet-definition.json`, `${JSON.stringify(u, null, 2)}\n`);
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
