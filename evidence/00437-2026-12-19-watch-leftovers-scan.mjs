// Leftovers scan after the live runs: reads each disposable file back and reports the last request
// the receiver got from Google (the tunnel is still up when this runs).
// Read-only. usage: node leftovers.mjs <repo-root> <receiver-hits.jsonl> <fileId>...   env: GOOGLE_MCP_ACCOUNT
import { readFileSync } from 'node:fs';
const [root, hitsFile, ...ids] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const out = (...a) => console.log(JSON.stringify([new Date().toISOString(), ...a]));
const client = new Client({ name: 'proof-421-leftovers', version: '0' });
await client.connect(new StdioClientTransport({ command: 'node', args: [`${root}/dist/drive/index.js`], env: { ...process.env } }));
for (const fileId of ids) {
  const r = await client.callTool({ name: 'get_file_metadata', arguments: { fileId } });
  out('get_file_metadata', fileId, r.isError ? r.content?.[0]?.text : `STILL READABLE: ${r.structuredContent?.title}`);
}
const hits = readFileSync(hitsFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((h) => /APIs-Google/.test(h.headers['user-agent'] ?? ''));
const last = hits[hits.length - 1];
out('receiver', { requestsFromGoogle: hits.length, lastAt: last?.at, lastChannel: last?.headers['x-goog-channel-id'], lastState: last?.headers['x-goog-resource-state'], secondsSinceLast: Math.round((Date.now() - Date.parse(last?.at)) / 1000) });
await client.close();
