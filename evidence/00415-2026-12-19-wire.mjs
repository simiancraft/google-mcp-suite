#!/usr/bin/env node
// Drives a built google-mcp-suite Calendar server over stdio with newline-delimited
// JSON-RPC (the MCP stdio transport), with no SDK and no dependencies.
//
//   node wire.mjs schema <dist/calendar/index.js>        offline: fake credentials, never contacts Google
//   node wire.mjs live   <dist/calendar/index.js> <acct> read-only acl.list calls on the account's primary calendar
//
// Output is the transcript. Account addresses and sync tokens are redacted before printing.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const [mode, bin, account] = process.argv.slice(2);

const env = { ...process.env };
if (mode === 'schema') {
  const dir = mkdtempSync(path.join(tmpdir(), 'wire-fake-'));
  mkdirSync(path.join(dir, 'tokens'));
  writeFileSync(
    path.join(dir, 'client_secret.json'),
    '{"installed":{"client_id":"ci","client_secret":"ci"}}',
  );
  writeFileSync(path.join(dir, 'tokens', 'ci.json'), '{"refresh_token":"ci","access_token":"ci"}');
  env.GOOGLE_MCP_DIR = dir;
  env.GOOGLE_MCP_ACCOUNT = 'ci';
} else {
  env.GOOGLE_MCP_ACCOUNT = account;
}

const child = spawn('node', [bin], { env, stdio: ['pipe', 'pipe', 'inherit'] });
const pending = new Map();
let buffer = '';
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  for (let nl = buffer.indexOf('\n'); nl !== -1; nl = buffer.indexOf('\n')) {
    const line = buffer.slice(0, nl);
    buffer = buffer.slice(nl + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  return new Promise((resolve) => pending.set(id, resolve));
}
function notify(method) {
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
}

// A sync token is an opaque cursor; print its length and a hash prefix so two
// tokens can be told apart without publishing either.
const tokenTag = (token) =>
  `<token len=${token.length} sha256=${createHash('sha256').update(token).digest('hex').slice(0, 12)}>`;
function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        /synctoken|pagetoken/i.test(key) && typeof inner === 'string' ? tokenTag(inner) : redact(inner),
      ]),
    );
  }
  if (typeof value === 'string') return value.replace(/[\w.+-]+@[\w.-]+\.\w+/g, '<address>');
  return value;
}
const show = (label, value) => console.log(`${label}\n${JSON.stringify(redact(value), null, 2)}\n`);

async function call(args) {
  show('>>> tools/call list_acl_rules', args);
  const { result } = await request('tools/call', { name: 'list_acl_rules', arguments: args });
  show('<<<', { isError: result.isError ?? false, structuredContent: result.structuredContent, text: result.isError ? result.content[0].text : '(same as structuredContent)' });
  return result;
}

const init = await request('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'wire-proof', version: '0' },
});
show('<<< initialize: serverInfo', init.result.serverInfo);
notify('notifications/initialized');

const { result: listed } = await request('tools/list', {});
if (mode === 'schema') {
  console.log(`<<< tools/list: ${listed.tools.length} tools`);
  console.log(`sha256 of every tool except list_acl_rules: ${createHash('sha256').update(JSON.stringify(listed.tools.filter((tool) => tool.name !== 'list_acl_rules'))).digest('hex')}`);
  console.log(`names: ${listed.tools.map((tool) => tool.name).join(' ')}\n`);
  show('<<< tools/list entry for list_acl_rules', listed.tools.find((tool) => tool.name === 'list_acl_rules'));
  await call({ syncToken: 'sync-1', showDeleted: false });
  await call({ calendarId: 'team@example.com', syncToken: 'sync-1', showDeleted: false, maxResults: 1 });
} else {
  const full = await call({});
  const first = full.structuredContent.nextSyncToken;
  if (first) {
    const delta = await call({ syncToken: first });
    await call({ syncToken: delta.structuredContent?.nextSyncToken ?? first, showDeleted: true });
    await call({ syncToken: first, showDeleted: false });
  }
  console.log('The next call sends a syncToken Google never issued (the literal string "not-a-real-sync-token").\n');
  await call({ syncToken: 'not-a-real-sync-token' });
}
child.stdin.end();
child.kill();
