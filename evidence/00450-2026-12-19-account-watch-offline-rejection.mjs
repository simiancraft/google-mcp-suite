// Offline input-rejection check for watch_calendar_entries and watch_settings, over the
// built stdio server. Run inside a container started with --network none and placeholder
// credentials, so no request can reach Google; a refusal therefore comes from input
// validation, and the control's failure names the URL the handler tried to reach.
const root = process.argv[2];
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const out = (...a) => console.log(JSON.stringify(a));
const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/calendar/index.js`],
  env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'offline' },
});
const client = new Client({ name: 'proof-431-offline', version: '0' });
await client.connect(transport);
const channelId = '00000000-0000-4000-8000-000000000431';
// The usage paragraph served in the MCP initialize result names all three watches.
const served = client.getInstructions() ?? '';
const watchText = served.match(/watch_events, watch_calendar_entries, and watch_settings.*?stop_channel using the returned id and resourceId\./s)?.[0];
out('initialize', 'instructions: the watch sentences', watchText ?? 'NOT FOUND');
const servedTools = (await client.listTools()).tools.map((t) => t.name);
out('tools/list', { count: servedTools.length, watches: servedTools.filter((n) => n.startsWith('watch_')), hasStopChannel: servedTools.includes('stop_channel') });
const good = 'https://hooks.example.com/calendar';
let ok = watchText !== undefined && servedTools.includes('watch_calendar_entries') && servedTools.includes('watch_settings');
const call = async (tool, label, args) => {
  const r = await client.callTool({ name: tool, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  out(tool, label, { input: args, isError: r.isError === true, text });
  return { isError: r.isError === true, text };
};
const mustReject = async (tool, label, args, pattern) => {
  const r = await call(tool, label, args);
  const pass = r.isError && r.text.includes(`Invalid arguments for ${tool}`) && (pattern ? pattern.test(r.text) : true);
  if (!pass) out('UNEXPECTED', tool, label);
  ok &&= pass;
};

for (const tool of ['watch_calendar_entries', 'watch_settings']) {
  // Neither account watch takes a calendarId.
  await mustReject(tool, 'rejected: calendarId', { channelId, address: good, calendarId: 'primary' }, /calendarId/);
  // The list paging and sync parameters are not inputs.
  await mustReject(tool, 'rejected: maxResults', { channelId, address: good, maxResults: 10 }, /maxResults/);
  await mustReject(tool, 'rejected: pageToken', { channelId, address: good, pageToken: 'page-2' }, /pageToken/);
  await mustReject(tool, 'rejected: syncToken', { channelId, address: good, syncToken: 'sync-1' }, /syncToken/);
  // The delivery type is not an input.
  await mustReject(tool, 'rejected: type', { channelId, address: good, type: 'web_hook' }, /type/);
  // The address must be an HTTPS URL.
  for (const address of ['http://hooks.example.com/calendar', 'hooks.example.com/calendar', 'ftp://hooks.example.com/calendar', '']) {
    await mustReject(tool, 'rejected: address', { channelId, address }, /address must be an HTTPS URL/);
  }
  await mustReject(tool, 'rejected: missing address', { channelId });
  await mustReject(tool, 'rejected: missing channelId', { address: good });
}
// The calendar-list filters belong to watch_calendar_entries only.
await mustReject('watch_settings', 'rejected: showHidden (a calendar-list filter)', { channelId, address: good, showHidden: true }, /showHidden/);
await mustReject('watch_settings', 'rejected: minAccessRole (a calendar-list filter)', { channelId, address: good, minAccessRole: 'owner' }, /minAccessRole/);
await mustReject('watch_calendar_entries', 'rejected: minAccessRole none', { channelId, address: good, minAccessRole: 'none' }, /minAccessRole/);
await mustReject('watch_calendar_entries', 'rejected: showHidden not a boolean', { channelId, address: good, showHidden: 'yes' }, /showHidden/);

// Controls: valid input passes validation and reaches the Google call, which cannot
// succeed here (no network). The failure must NOT be an input-validation error, and it
// names the URL requested.
const control = async (tool, label, args, urlPattern) => {
  const r = await call(tool, label, args);
  const pass = r.isError && !/Invalid arguments/.test(r.text) && urlPattern.test(r.text);
  if (!pass) out('UNEXPECTED', tool, label);
  ok &&= pass;
};
await control('watch_settings', 'control: channel fields only, no network', { channelId, address: good, token: 'offline-token', ttl: 3600 }, /\/calendar\/v3\/users\/me\/settings\/watch/);
await control('watch_calendar_entries', 'control: channel fields only, no network', { channelId, address: good }, /\/calendar\/v3\/users\/me\/calendarList\/watch/);
await control(
  'watch_calendar_entries',
  'control: all four filters, no network',
  { channelId, address: good, token: 'offline-token', ttl: 3600, minAccessRole: 'writer', showDeleted: true, showHidden: true, showOwnOrganizationOnly: false },
  /\/calendar\/v3\/users\/me\/calendarList\/watch/,
);
out('verdict', ok ? 'PASS' : 'FAIL');
await client.close();
process.exit(ok ? 0 : 1);
