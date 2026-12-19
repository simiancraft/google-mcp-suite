// What the Sheets server puts on the wire in tools/list, at two built checkouts, compared tool by
// tool. tools/list sends nothing to Google. No SDK on the client side: newline-delimited JSON-RPC
// over stdio, so what is compared is what each server wrote.
// usage: node tools-list-diff.mjs <base-checkout> <head-checkout>
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

const [, , baseDir, headDir] = process.argv;

async function toolsList(dir) {
  const child = spawn('node', [`${dir}/dist/sheets/index.js`], {
    env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'agents' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  createInterface({ input: child.stdout }).on('line', (line) => {
    if (!line.trim()) return;
    const msg = JSON.parse(line);
    pending.get(msg.id)?.(msg);
  });
  let id = 0;
  const request = (method, params) =>
    new Promise((resolve) => {
      const myId = ++id;
      pending.set(myId, resolve);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: myId, method, params })}\n`);
    });
  await request('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'proof-413', version: '0' },
  });
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
  const { tools } = (await request('tools/list', {})).result;
  child.kill();
  return tools;
}

const commit = (dir) => execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD']).toString().trim();
const base = await toolsList(baseDir);
const head = await toolsList(headDir);
console.log(`base ${commit(baseDir)}: ${base.length} tools`);
console.log(`head ${commit(headDir)}: ${head.length} tools`);

const byName = (tools) => new Map(tools.map((t) => [t.name, t]));
const b = byName(base);
const h = byName(head);
const added = [...h.keys()].filter((n) => !b.has(n));
const removed = [...b.keys()].filter((n) => !h.has(n));
const changed = [...h.keys()].filter((n) => b.has(n) && JSON.stringify(b.get(n)) !== JSON.stringify(h.get(n)));
console.log(`added: ${JSON.stringify(added)}  removed: ${JSON.stringify(removed)}  changed: ${JSON.stringify(changed)}`);
console.log(`byte-identical tools: ${[...h.keys()].filter((n) => b.has(n) && !changed.includes(n)).length}`);

// Every tool whose schema mentions a condition, a data validation rule, or a dropdown style.
const mentions = (t, re) => re.test(JSON.stringify(t));
for (const [label, re] of [
  ['tools whose input or output schema carries a condition "type" enum with ONE_OF_LIST', /ONE_OF_LIST/],
  ['tools whose schema carries dataValidation, dropdownStyle, customUiMode, or allowMultipleSelections', /dataValidation|dropdownStyle|customUiMode|allowMultipleSelections/],
]) {
  console.log(`\n${label}:`);
  for (const t of head.filter((x) => mentions(x, re))) {
    console.log(`  ${t.name}: ${changed.includes(t.name) ? 'CHANGED' : 'identical at base and head'}`);
  }
}

// A flat path listing of a JSON value, so a diff reads as added and removed leaves.
function leaves(value, path = '', out = new Map()) {
  if (value !== null && typeof value === 'object') {
    const entries = Array.isArray(value) ? value.map((v, i) => [i, v]) : Object.entries(value);
    if (entries.length === 0) out.set(path, Array.isArray(value) ? '[]' : '{}');
    for (const [k, v] of entries) leaves(v, `${path}/${k}`, out);
  } else out.set(path, JSON.stringify(value));
  return out;
}
for (const name of changed) {
  const lb = leaves(b.get(name));
  const lh = leaves(h.get(name));
  console.log(`\n===== ${name}: leaves removed (-) and added (+), base to head =====`);
  for (const [p, v] of lb) if (lh.get(p) !== v) console.log(`- ${p} = ${v}`);
  for (const [p, v] of lh) if (lb.get(p) !== v) console.log(`+ ${p} = ${v}`);
}

const rule = h.get('set_data_validation').inputSchema.properties.rule;
console.log('\n===== head: set_data_validation inputSchema.properties.rule, as served =====');
console.log(JSON.stringify(rule, null, 2));
