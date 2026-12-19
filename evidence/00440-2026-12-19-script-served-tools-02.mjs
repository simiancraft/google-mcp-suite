// Drives the built Chat stdio server over MCP (newline-delimited JSON-RPC) and prints
// what a client receives. Usage: node <this script> <path to dist/chat/index.js>
// The server runs with a throwaway GOOGLE_MCP_DIR holding a fake client secret and a fake
// token, inside an empty network namespace when `unshare -rn` is available, so nothing here
// can reach Google or a real account. Only refusal paths are called.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const entry = process.argv[2];
const dir = mkdtempSync(path.join(tmpdir(), 'prove-416-mcp-'));
mkdirSync(path.join(dir, 'tokens'));
writeFileSync(path.join(dir, 'client_secret.json'), '{"installed":{"client_id":"fake","client_secret":"fake"}}');
writeFileSync(path.join(dir, 'tokens', 'fake.json'), '{"refresh_token":"fake","access_token":"fake"}');

const isolated = spawnSync('unshare', ['-rn', 'true']).status === 0;
const [cmd, args] = isolated ? ['unshare', ['-rn', 'node', entry]] : ['node', [entry]];
const child = spawn(cmd, args, {
  env: { PATH: process.env.PATH, GOOGLE_MCP_DIR: dir, GOOGLE_MCP_ACCOUNT: 'fake' },
  stdio: ['pipe', 'pipe', 'inherit'],
});

let buffer = '';
const waiting = new Map();
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  let nl;
  while ((nl = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, nl).trim();
    buffer = buffer.slice(nl + 1);
    if (!line) continue;
    const message = JSON.parse(line);
    waiting.get(message.id)?.(message);
  }
});
let id = 0;
const request = (method, params) =>
  new Promise((resolve) => {
    id += 1;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

const out = { networkNamespace: isolated ? 'empty (unshare -rn)' : 'host' };
const init = await request('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'prove-416', version: '0' },
});
out.serverInfo = init.result.serverInfo;
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

const { result } = await request('tools/list', {});
out.toolNames = result.tools.map((tool) => tool.name);
out.tools = result.tools.filter((tool) => tool.name.startsWith('mark_as_'));

const eleven = Array.from({ length: 11 }, (_, i) => `spaces/S${i}`);
const calls = [
  ['mark_as_read', {}],
  ['mark_as_read', { conversationIds: [], threadIds: [] }],
  ['mark_as_read', { conversationIds: eleven }],
  ['mark_as_read', { conversationIds: ['spaces/A'], userId: 'users/2' }],
  ['mark_as_read', { conversationIds: ['not-a-space', 'users/me/spaces/A'], threadIds: ['spaces/A'] }],
  ['mark_as_unread', { conversationId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: '2026-03-04T05:06:07Z' }],
  ['mark_as_unread', { lastReadTime: '2026-03-04T05:06:07Z', conversationId: 'spaces/A', threadId: 'spaces/A/threads/T' }],
  ['mark_as_unread', { lastReadTime: '2026-02-30T00:00:00Z', conversationId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: 'yesterday', threadId: 'spaces/A/threads/T' }],
  ['mark_as_unread', { lastReadTime: '1969-12-31T23:59:59.999999999Z', threadId: 'spaces/A/threads/T' }],
  ['mark_as_unread', { lastReadTime: '2026-03-04T05:06:07Z', threadId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: '0001-01-01T00:00:00+01:00', conversationId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: '9999-12-31T23:59:59-01:00', conversationId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: '9999-12-31T23:59:59-01:00', threadId: 'spaces/A/threads/T' }],
  ['mark_as_unread', { lastReadTime: '0000-01-01T00:00:00Z', conversationId: 'spaces/A' }],
  ['mark_as_unread', { lastReadTime: '0000-12-31T23:59:59-23:59', conversationId: 'spaces/A' }],
];
out.calls = [];
for (const [name, argumentsObject] of calls) {
  const response = await request('tools/call', { name, arguments: argumentsObject });
  out.calls.push({ name, arguments: argumentsObject, result: response.result ?? response.error });
}
child.kill();
console.log(JSON.stringify(out, null, 2));
