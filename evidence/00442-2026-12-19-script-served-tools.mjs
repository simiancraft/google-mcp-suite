// Drives a built Calendar stdio server over MCP (newline-delimited JSON-RPC) and prints what a
// client receives: every served tool name, a hash of every served tool definition, the full
// list_calendar_entries definition, and the answers to calls the input schema refuses.
// usage: node served-tools.mjs <path to dist/calendar/index.js>
// The server runs with a throwaway GOOGLE_MCP_DIR holding a fake client secret and a fake token,
// inside an empty network namespace when `unshare -rn` is available, so nothing here can reach
// Google or a real account. Without `unshare` (the output's networkNamespace says "host") the
// fake credentials are all Google's token endpoint ever sees. The last two calls pass the schema
// and then fail at authorization (no network, or "invalid_client" for the fake client), which
// shows they got past validation.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const entry = process.argv[2];
const dir = mkdtempSync(path.join(tmpdir(), 'prove-414-mcp-'));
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
  clientInfo: { name: 'prove-414', version: '0' },
});
out.serverInfo = init.result.serverInfo;
out.instructionsSha256 = createHash('sha256').update(init.result.instructions ?? '').digest('hex');
child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

const { result } = await request('tools/list', {});
out.toolCount = result.tools.length;
out.toolDefinitionSha256 = Object.fromEntries(
  result.tools.map((tool) => [tool.name, createHash('sha256').update(JSON.stringify(tool)).digest('hex')]),
);
out.list_calendar_entries = result.tools.find((tool) => tool.name === 'list_calendar_entries');

const calls = [
  { syncToken: 'sync-1', minAccessRole: 'reader' },
  { syncToken: 'sync-1', showOwnOrganizationOnly: true },
  { syncToken: 'sync-1', showOwnOrganizationOnly: false },
  { syncToken: 'sync-1', showDeleted: false },
  { syncToken: 'sync-1', showHidden: false },
  { syncToken: 'sync-1', minAccessRole: 'owner', showOwnOrganizationOnly: false, showDeleted: false, showHidden: false },
  { syncToken: 'sync-1', unknownOption: true },
  { syncToken: 'sync-1', pageToken: 'delta-2', maxResults: 50, showDeleted: true, showHidden: true },
  { showDeleted: false, showHidden: false, showOwnOrganizationOnly: false, minAccessRole: 'reader' },
];
out.calls = [];
for (const argumentsObject of calls) {
  const response = await request('tools/call', { name: 'list_calendar_entries', arguments: argumentsObject });
  out.calls.push({ arguments: argumentsObject, result: response.result ?? response.error });
}
child.kill();
rmSync(dir, { recursive: true, force: true });
console.log(JSON.stringify(out, null, 2));
