// Leftovers scan after the live runs. For every channel the runs opened: stop_channel again, which
// Google refuses as not found once a channel is gone. For every temporary calendar: read it back.
// Then scan the calendar list (hidden entries included) for anything this proof named.
// usage: node leftovers.mjs <repo-root> <run-transcript>...   env: GOOGLE_MCP_ACCOUNT
import { readFileSync } from 'node:fs';
const [root, ...runs] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const redact = (s) => String(s).replace(/for project '\d+'/g, "for project '[project number redacted]'");
const out = (...a) => console.log(JSON.stringify([new Date().toISOString(), ...a]));
const client = new Client({ name: 'proof-431-leftovers', version: '0' });
await client.connect(new StdioClientTransport({ command: 'node', args: [`${root}/dist/calendar/index.js`], env: { ...process.env } }));

const channels = [];
const calendars = [];
for (const file of runs) {
  for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const [, label, value] = JSON.parse(line);
    if (/^call watch_(calendar_entries|settings)$/.test(label) && value.result?.id && value.result?.resourceId && !value.result.isError)
      channels.push({ run: file.match(/run(\d+)/)?.[1], tool: label.slice(5), id: value.result.id, resourceId: value.result.resourceId });
    if (label === 'call create_calendar' && value.result?.id) calendars.push({ run: file.match(/run(\d+)/)?.[1], id: value.result.id });
  }
}
let ok = true;
let confirmedGone = 0;
for (const ch of channels) {
  const r = await client.callTool({ name: 'stop_channel', arguments: { channelId: ch.id, resourceId: ch.resourceId } });
  const text = redact(r.content?.[0]?.text ?? '');
  const gone = r.isError === true && /not found/i.test(text);
  ok &&= gone;
  if (gone) confirmedGone++;
  out('stop_channel again', ch, gone ? 'refused: not found (the channel is gone)' : `UNEXPECTED: ${r.isError ? text : 'a channel was still open and has now been stopped'}`);
}
for (const cal of calendars) {
  const r = await client.callTool({ name: 'get_calendar', arguments: { calendarId: cal.id } });
  const gone = r.isError === true && /not found/i.test(r.content?.[0]?.text ?? '');
  ok &&= gone;
  out('get_calendar', cal, gone ? 'Not Found' : `UNEXPECTED: ${r.isError ? r.content?.[0]?.text : 'still readable'}`);
}
let pageToken;
let scanned = 0;
const found = [];
do {
  const r = await client.callTool({ name: 'list_calendar_entries', arguments: { showHidden: true, ...(pageToken ? { pageToken } : {}) } });
  if (r.isError) { out('list_calendar_entries failed', r.content?.[0]?.text); ok = false; break; }
  const s = r.structuredContent;
  scanned += s.entries.length;
  for (const e of s.entries) if (/proof-431/.test(e.summary ?? '') || calendars.some((c) => c.id === e.id)) found.push({ id: e.id, summary: e.summary });
  pageToken = s.nextPageToken;
} while (pageToken);
ok &&= found.length === 0;
out('calendar list entries scanned (hidden included)', scanned, 'entries from this proof', found);
out('totals', { channelsOpenedAcrossRuns: channels.length, channelsConfirmedGone: confirmedGone, temporaryCalendars: calendars.length });
out('verdict', ok ? 'PASS' : 'FAIL');
await client.close();
process.exit(ok ? 0 : 1);
