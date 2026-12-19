// Offline input-rejection check for watch_events, over the built stdio server.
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
const client = new Client({ name: 'proof-429-offline', version: '0' });
await client.connect(transport);
const channelId = '00000000-0000-4000-8000-000000000429';
const call = async (label, args) => {
  const r = await client.callTool({ name: 'watch_events', arguments: args });
  out(label, { input: args, isError: r.isError === true, text: r.content?.[0]?.text });
  return r;
};
const bad = [
  'http://hooks.example.com/calendar',
  'hooks.example.com/calendar',
  'https:hooks.example.com',
  'https://',
  'ftp://hooks.example.com/calendar',
  'HTTPS://hooks.example.com/calendar',
  'wss://hooks.example.com/calendar',
  '',
];
let ok = true;
for (const address of bad) {
  const r = await call('rejected', { channelId, address });
  ok &&= r.isError === true && /address must be an HTTPS URL/.test(r.content?.[0]?.text ?? '') && /Invalid arguments for watch_events/.test(r.content?.[0]?.text ?? '');
}
const missing = await call('missing address', { channelId });
ok &&= missing.isError === true && /Invalid arguments for watch_events/.test(missing.content?.[0]?.text ?? '');
const extra = await call('unknown key', { channelId, address: 'https://hooks.example.com/calendar', type: 'web_hook' });
ok &&= extra.isError === true && /Invalid arguments for watch_events/.test(extra.content?.[0]?.text ?? '');
// Control: a valid HTTPS address passes validation and reaches the Google call, which
// cannot succeed here (no network). Its failure must NOT be an input-validation error.
const control = await call('control: valid https address, no network', { channelId, address: 'https://hooks.example.com/calendar' });
ok &&= control.isError === true && !/Invalid arguments/.test(control.content?.[0]?.text ?? '');
out('verdict', ok ? 'PASS' : 'FAIL');
await client.close();
process.exit(ok ? 0 : 1);
