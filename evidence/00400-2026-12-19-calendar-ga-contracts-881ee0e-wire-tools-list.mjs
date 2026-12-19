// Start the built Calendar stdio server and read its real `tools/list` reply,
// then print the three definitions this change touches.
//
// Run from the repository root after `bun run build`:
//   node wire-tools-list.mjs
// The server is pointed at a throwaway config directory holding a fake client
// and a fake token, the same fixture the CI Docker smoke test uses. Listing
// tools makes no Google call.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'wire-'));
mkdirSync(join(dir, 'tokens'));
writeFileSync(join(dir, 'client_secret.json'), '{"installed":{"client_id":"ci","client_secret":"ci"}}');
writeFileSync(join(dir, 'tokens', 'ci.json'), '{"refresh_token":"ci","access_token":"ci"}');

const child = spawn(process.execPath, ['dist/calendar/index.js'], {
  env: { PATH: process.env.PATH, GOOGLE_MCP_DIR: dir, GOOGLE_MCP_ACCOUNT: 'ci' },
  stdio: ['pipe', 'pipe', 'inherit'],
});
const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
let buffer = '';
const timer = setTimeout(() => { console.error('timed out'); child.kill(); process.exit(1); }, 15000);
child.stdout.on('data', (chunk) => {
  buffer += chunk;
  let newline = buffer.indexOf('\n');
  while (newline >= 0) {
    const reply = JSON.parse(buffer.slice(0, newline));
    buffer = buffer.slice(newline + 1);
    newline = buffer.indexOf('\n');
    if (reply.id === 1) {
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    }
    if (reply.id === 2) {
      const byName = Object.fromEntries(reply.result.tools.map((tool) => [tool.name, tool]));
      const level = (name) => byName[name].inputSchema.properties.notificationLevel;
      console.log(JSON.stringify({
        server: 'dist/calendar/index.js',
        toolCount: reply.result.tools.length,
        'list_calendars.outputSchema.properties.calendars.items': {
          properties: Object.keys(byName.list_calendars.outputSchema.properties.calendars.items.properties),
          required: byName.list_calendars.outputSchema.properties.calendars.items.required,
        },
        'delete_event.inputSchema.properties.notificationLevel': level('delete_event'),
        'respond_to_event.inputSchema.properties.notificationLevel': level('respond_to_event'),
      }, null, 2));
      clearTimeout(timer);
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  }
});
send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'wire-check', version: '0' } } });
