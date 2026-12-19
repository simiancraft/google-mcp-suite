// Leftovers scan after the live runs: reads each temporary calendar back and scans the calendar list.
// usage: node leftovers.mjs <repo-root> <calendarId>...   env: GOOGLE_MCP_ACCOUNT
const [root, ...ids] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const out = (...a) => console.log(JSON.stringify([new Date().toISOString(), ...a]));
const client = new Client({ name: 'proof-430-leftovers', version: '0' });
await client.connect(new StdioClientTransport({ command: 'node', args: [`${root}/dist/calendar/index.js`], env: { ...process.env } }));
for (const calendarId of ids) {
  const r = await client.callTool({ name: 'get_calendar', arguments: { calendarId } });
  out('get_calendar', calendarId, r.isError ? r.content?.[0]?.text : `still readable: ${r.structuredContent?.summary}`);
}
let pageToken;
let scanned = 0;
const found = [];
do {
  const r = await client.callTool({ name: 'list_calendar_entries', arguments: pageToken ? { pageToken } : {} });
  if (r.isError) { out('list_calendar_entries failed', r.content?.[0]?.text); break; }
  const s = r.structuredContent;
  const entries = s.entries ?? s.calendars ?? s.items ?? [];
  scanned += entries.length;
  for (const e of entries) if (/proof-430/.test(e.summary ?? '')) found.push({ id: e.id, summary: e.summary });
  pageToken = s.nextPageToken;
} while (pageToken);
out('calendar list entries scanned', scanned, 'entries whose summary contains proof-430', found);
await client.close();
