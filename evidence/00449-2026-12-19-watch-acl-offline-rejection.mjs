// Offline input-refusal check for watch_acl_rules, over the built stdio server.
// Run inside a container started with --network none and placeholder credentials,
// so no request can reach Google; a refusal therefore comes from input validation.
const root = process.argv[2];
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const out = (...a) => console.log(JSON.stringify(a));
const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/calendar/index.js`],
  env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'offline' },
});
const client = new Client({ name: 'proof-430-offline', version: '0' });
await client.connect(transport);
const channelId = '00000000-0000-4000-8000-000000000430';
const good = 'https://hooks.example.com/calendar-sharing';
const call = async (label, args) => {
  const r = await client.callTool({ name: 'watch_acl_rules', arguments: args });
  out(label, { input: args, isError: r.isError === true, text: r.content?.[0]?.text });
  return r;
};
const invalid = (r) => r.isError === true && /Invalid arguments for watch_acl_rules/.test(r.content?.[0]?.text ?? '');
let ok = true;

// The served input schema: what the operation advertises.
const t = (await client.listTools()).tools.find((x) => x.name === 'watch_acl_rules');
out('tools/list watch_acl_rules', {
  properties: Object.keys(t?.inputSchema?.properties ?? {}),
  required: t?.inputSchema?.required,
  additionalProperties: t?.inputSchema?.additionalProperties,
  annotations: t?.annotations,
  _meta: t?._meta,
});
ok &&= JSON.stringify(Object.keys(t?.inputSchema?.properties ?? {}).sort()) === JSON.stringify(['address', 'calendarId', 'channelId', 'token', 'ttl']);
ok &&= t?.inputSchema?.additionalProperties === false;

// Non-HTTPS addresses.
for (const address of ['http://hooks.example.com/calendar-sharing', 'hooks.example.com/calendar-sharing', 'https:hooks.example.com', 'https://', 'ftp://hooks.example.com/x', 'HTTPS://hooks.example.com/x', 'wss://hooks.example.com/x', '']) {
  const r = await call('refused: address', { channelId, address });
  ok &&= invalid(r) && /address must be an HTTPS URL/.test(r.content?.[0]?.text ?? '');
}
// Missing required fields.
ok &&= invalid(await call('refused: missing address', { channelId }));
ok &&= invalid(await call('refused: missing channelId', { address: good }));
// The acl.list parameters the discovery document carries on acl.watch but the reference page does not document.
for (const extra of [{ showDeleted: true }, { syncToken: 'token' }, { maxResults: 10 }, { pageToken: 'page' }]) {
  ok &&= invalid(await call('refused: acl.list parameter', { channelId, address: good, ...extra }));
}
// Other unknown keys, including the event watch's own filter.
ok &&= invalid(await call('refused: unknown key', { channelId, address: good, type: 'web_hook' }));
ok &&= invalid(await call('refused: unknown key', { channelId, address: good, eventTypes: ['default'] }));
// Controls: valid input passes validation and reaches the Google call, which cannot succeed
// here (no network). The failure must NOT be an input-validation error, and it names the URL
// the request was for, so it also shows where calendarId goes.
const c1 = await call('control: valid input, default calendar, no network', { channelId, address: good });
ok &&= c1.isError === true && !/Invalid arguments/.test(c1.content?.[0]?.text ?? '') && /calendars\/primary\/acl\/watch/.test(c1.content?.[0]?.text ?? '');
const c2 = await call('control: valid input, named calendar, token and ttl, no network', { calendarId: 'team@example.com', channelId, address: good, token: 'target=team-sharing', ttl: 3600 });
ok &&= c2.isError === true && !/Invalid arguments/.test(c2.content?.[0]?.text ?? '') && /calendars\/team(%40|@)example\.com\/acl\/watch/.test(c2.content?.[0]?.text ?? '');
out('verdict', ok ? 'PASS' : 'FAIL');
await client.close();
process.exit(ok ? 0 : 1);
