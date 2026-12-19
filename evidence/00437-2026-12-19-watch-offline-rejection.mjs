// Offline input-rejection check for watch_changes, watch_file, and stop_channel, over the built
// stdio Drive server. Run inside a container started with --network none and placeholder
// credentials, so no request can reach Google; a refusal therefore comes from input validation.
const root = process.argv[2];
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const out = (...a) => console.log(JSON.stringify(a));
const transport = new StdioClientTransport({
  command: 'node',
  args: [`${root}/dist/drive/index.js`],
  env: { ...process.env, GOOGLE_MCP_ACCOUNT: 'offline' },
});
const client = new Client({ name: 'proof-421-offline', version: '0' });
await client.connect(transport);
const channelId = '00000000-0000-4000-8000-000000000421';
const good = 'https://hooks.example.com/drive';
let ok = true;
const call = async (label, name, args) => {
  const r = await client.callTool({ name, arguments: args });
  const text = r.content?.[0]?.text ?? '';
  const shown = JSON.parse(JSON.stringify(args, (k, v) => (typeof v === 'string' && v.length > 80 ? `${v.slice(0, 8)}... (${v.length} characters)` : v)));
  out(label, name, { input: shown, isError: r.isError === true, text });
  return { isError: r.isError === true, text };
};
// A refusal by input validation: the server names the tool and the offending field.
const refused = async (label, name, args, pattern) => {
  const r = await call(label, name, args);
  const pass = r.isError && r.text.includes(`Invalid arguments for ${name}`) && pattern.test(r.text);
  if (!pass) out('UNEXPECTED', label, name);
  ok &&= pass;
};
const bases = { watch_changes: { pageToken: '1', channelId }, watch_file: { fileId: 'file-1', channelId } };
const badAddresses = [
  'http://hooks.example.com/drive',
  'hooks.example.com/drive',
  'https:hooks.example.com',
  'https://',
  'ftp://hooks.example.com/drive',
  'HTTPS://hooks.example.com/drive',
  'wss://hooks.example.com/drive',
  '',
];
for (const [name, base] of Object.entries(bases)) {
  for (const address of badAddresses) await refused('address refused', name, { ...base, address }, /address must be an HTTPS URL/);
  await refused('missing address', name, base, /address/);
  await refused('missing channelId', name, { ...base, channelId: undefined, address: good }, /channelId/);
  await refused('empty channelId', name, { ...base, channelId: '', address: good }, /channelId/);
  await refused('channelId of 65 characters', name, { ...base, channelId: 'c'.repeat(65), address: good }, /channelId/);
  await refused('token of 257 characters', name, { ...base, address: good, token: 't'.repeat(257) }, /token/);
  for (const expiration of ['tomorrow', '2026-12-20T00:00:00Z', '-1', '1797690836952.5', ''])
    await refused('expiration refused', name, { ...base, address: good, expiration }, /expiration must be a Unix timestamp in milliseconds/);
  await refused('expiration as a number', name, { ...base, address: good, expiration: 1797690836952 }, /expiration/);
  await refused('unknown key: type', name, { ...base, address: good, type: 'web_hook' }, /Unrecognized key/);
  await refused('unknown key: ttl', name, { ...base, address: good, ttl: 3600 }, /Unrecognized key/);
}
await refused('missing pageToken', 'watch_changes', { channelId, address: good }, /pageToken/);
await refused('unknown key: pageSize', 'watch_changes', { pageToken: '1', channelId, address: good, pageSize: 10 }, /Unrecognized key/);
await refused('missing fileId', 'watch_file', { channelId, address: good }, /fileId/);
await refused('missing resourceId', 'stop_channel', { channelId }, /resourceId/);
await refused('empty resourceId', 'stop_channel', { channelId, resourceId: '' }, /resourceId/);
await refused('empty channelId', 'stop_channel', { channelId: '', resourceId: 'r' }, /channelId/);
await refused('missing channelId', 'stop_channel', { resourceId: 'r' }, /channelId/);
await refused('unknown key: address', 'stop_channel', { channelId, resourceId: 'r', address: good }, /Unrecognized key/);
// Controls: valid input passes validation and reaches the Google call, which cannot succeed here
// (no network). Its failure must NOT be an input-validation error.
const controls = [
  ['watch_changes', { pageToken: '1', channelId: 'c'.repeat(64), address: good, token: 't'.repeat(256), expiration: '1797690836952' }],
  ['watch_file', { fileId: 'file-1', channelId, address: good }],
  ['stop_channel', { channelId, resourceId: 'r' }],
];
for (const [name, args] of controls) {
  const r = await call('control: valid input, no network', name, args);
  const pass = r.isError && !/Invalid arguments/.test(r.text);
  if (!pass) out('UNEXPECTED', 'control', name);
  ok &&= pass;
}
out('verdict', ok ? 'PASS' : 'FAIL');
await client.close();
process.exit(ok ? 0 : 1);
