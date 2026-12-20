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

const GA = ['insert_dimension', 'copy_sheet_to_another_spreadsheet'];
const RENAMED = { insert_dimension: 'rest_insert_dimension' };
const KEPT = 'copy_sheet';
const HINTS = ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint'];

console.log('\n## A. tools/list inventory');
const bn = b.tools.map((t) => t.name);
const hn = h.tools.map((t) => t.name);
console.log(`base: ${bn.length} entries (${new Set(bn).size} distinct names)`);
console.log(`head: ${hn.length} entries (${new Set(hn).size} distinct names)`);
const added = hn.filter((n) => !bn.includes(n));
const removed = bn.filter((n) => !hn.includes(n));
console.log(`names only at the head: ${JSON.stringify(added)}`);
console.log(`names only at the base: ${JSON.stringify(removed)}`);
check('every head name is distinct', new Set(hn).size === hn.length);
check('the head adds exactly copy_sheet_to_another_spreadsheet and rest_insert_dimension, and removes no name', canon([...added].sort()) === canon(['copy_sheet_to_another_spreadsheet', 'rest_insert_dimension']) && removed.length === 0);
for (const name of [...GA, ...Object.values(RENAMED), KEPT]) check(`${name} is listed exactly once at the head`, hn.filter((n) => n === name).length === 1);
const mcpSourced = (tools) => tools.filter((t) => t._meta?.['com.simiancraft.google-mcp/source']?.includes('/reference/mcp/tools_list/')).map((t) => t.name);
console.log(`base entries whose source is a tools_list page, in listed order: ${JSON.stringify(mcpSourced(b.tools))}`);
console.log(`head entries whose source is a tools_list page, in listed order: ${JSON.stringify(mcpSourced(h.tools))}`);
check('the head lists the tools first, the two new ones after the four the base had', canon(hn.slice(0, 6)) === canon([...mcpSourced(b.tools), ...GA]) && mcpSourced(h.tools).length === 6);
console.log(`head positions: ${[...GA, ...Object.values(RENAMED), KEPT].map((n) => `${n} ${hn.indexOf(n) + 1}`).join(', ')} of ${hn.length}`);
console.log(`base positions: insert_dimension ${bn.indexOf('insert_dimension') + 1}, copy_sheet ${bn.indexOf('copy_sheet') + 1} of ${bn.length}`);

console.log('\n## B. Every base entry, compared whole with the head entry of the same name');
const byName = (tools) => new Map(tools.map((t) => [t.name, t]));
const hb = byName(h.tools);
const bb = byName(b.tools);
const changed = b.tools.filter((t) => canon(t) !== canon(hb.get(t.name)));
console.log(`entries compared (name, description, annotations, _meta, inputSchema, outputSchema, any other member): ${b.tools.length}`);
console.log(`entries that differ: ${changed.length} ${JSON.stringify(changed.map((t) => t.name))}`);
check('the only base name whose entry changed is insert_dimension', canon(changed.map((t) => t.name)) === canon(['insert_dimension']));
const untouchedBase = b.tools.filter((t) => !(t.name in RENAMED));
const untouchedHead = h.tools.filter((t) => !GA.includes(t.name) && !Object.values(RENAMED).includes(t.name));
console.log(`sha256 of the ${untouchedBase.length} other base entries, canonical JSON:  ${sha256(canon(untouchedBase))}`);
console.log(`sha256 of the same ${untouchedHead.length} names at the head, canonical JSON: ${sha256(canon(untouchedHead))}`);
check('the other entries are identical at the head, in the same order', canon(untouchedBase) === canon(untouchedHead));
check('copy_sheet is the same entry at the base and at the head (canonical JSON)', canon(bb.get(KEPT)) === canon(hb.get(KEPT)), `sha256 ${sha256(canon(hb.get(KEPT)))}`);

console.log('\n## C. The former insert contract under its rest name: the base entry beside the head entry');
for (const [old, now] of Object.entries(RENAMED)) {
  const was = bb.get(old);
  const is = hb.get(now);
  const members = [...new Set([...Object.keys(was), ...Object.keys(is)])];
  const differing = members.filter((m) => canon(was[m]) !== canon(is[m]));
  console.log(`base ${old} against head ${now}: members that differ: ${JSON.stringify(differing)}`);
  check(`head ${now} differs from base ${old} in name and description only`, canon(differing.sort()) === canon(['description', 'name']));
  check(`head ${now} keeps the base inputSchema, outputSchema, annotations, and _meta (canonical JSON)`, ['inputSchema', 'outputSchema', 'annotations', '_meta'].every((m) => canon(was[m]) === canon(is[m])));
  console.log(`  base description: ${JSON.stringify(was.description)}`);
  console.log(`  head description: ${JSON.stringify(is.description)}`);
  check(`the head description of ${now} is the base description plus one appended sentence`, is.description.startsWith(`${was.description} `) && (is.description.slice(was.description.length).match(/\./g) ?? []).length === 1);
  check(`${now} sits where ${old} sat among the methods`, bn.indexOf(old) - mcpSourced(b.tools).length === hn.indexOf(now) - mcpSourced(h.tools).length, `method position ${hn.indexOf(now) - mcpSourced(h.tools).length + 1}`);
}

console.log('\n## D. Hint sets over the whole list');
const set = (tools, hint, value) => tools.filter((t) => t.annotations?.[hint] === value).map((t) => t.name);
for (const [label, hint, value] of [['read-only', 'readOnlyHint', true], ['destructive', 'destructiveHint', true], ['not idempotent', 'idempotentHint', false], ['open-world', 'openWorldHint', true]]) {
  const bs = set(b.tools, hint, value);
  const hs = set(h.tools, hint, value);
  console.log(`${label}: base ${bs.length}, head ${hs.length}; only at the head: ${JSON.stringify(hs.filter((n) => !bs.includes(n)))}; only at the base: ${JSON.stringify(bs.filter((n) => !hs.includes(n)))}`);
}
check('every head entry carries all four hints as booleans', h.tools.every((t) => HINTS.every((k) => typeof t.annotations?.[k] === 'boolean')));
const quad = (t) => HINTS.map((k) => (t.annotations[k] ? 'T' : 'F')).join(' ');
console.log('readOnly destructive idempotent openWorld:');
for (const name of [...GA, ...Object.values(RENAMED), KEPT]) console.log(`head ${name}: ${quad(hb.get(name))}`);
for (const name of [...Object.keys(RENAMED), KEPT]) console.log(`base ${name}: ${quad(bb.get(name))}`);
check('both tools carry F F F T', GA.every((n) => quad(hb.get(n)) === 'F F F T'));
check('rest_insert_dimension and copy_sheet carry F F F F', quad(hb.get('rest_insert_dimension')) === 'F F F F' && quad(hb.get(KEPT)) === 'F F F F');

console.log('\n## E. The two tools as served at the head, whole');
for (const name of GA) console.log(JSON.stringify(hb.get(name), null, 2));

console.log('\n## F. insert_dimension as served at the base, and copy_sheet (the same at both), whole');
console.log(JSON.stringify(bb.get('insert_dimension'), null, 2));
console.log(JSON.stringify(hb.get(KEPT), null, 2));

console.log('\n## G. Served instructions (initialize result)');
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
const named = [...new Set((h.instructions.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []))].filter((w) => !hn.includes(w));
console.log(`snake_case words in the head instructions that are not a served name: ${JSON.stringify(named)}`);
check('the head instructions name both tools, rest_insert_dimension, and copy_sheet', [...GA, 'rest_insert_dimension', KEPT].every((n) => new RegExp(`\\b${n}\\b`).test(h.instructions)));

if (outDir) writeFileSync(`${outDir}/head-tools-list.json`, `${JSON.stringify({ commit: h.commit, tools: h.tools }, null, 2)}\n`);
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
