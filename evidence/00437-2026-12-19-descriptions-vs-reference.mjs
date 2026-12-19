// Compare what the built Drive server serves for watch_changes, watch_file, and stop_channel
// against Google's public Drive v3 discovery document, field by field, and check the limits the
// descriptions state against Google's push notifications guide.
// No Google account call is made: tools/list only, plus two public URLs.
//
// usage: node descriptions.mjs <repo-root>     env: GOOGLE_MCP_ACCOUNT (any configured label)
const [root] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const DISCOVERY = 'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest';
const GUIDE = 'https://developers.google.com/workspace/drive/api/guides/push';
const d = await (await fetch(DISCOVERY)).json();
console.log(`discovery: ${DISCOVERY} revision ${d.revision}`);

const client = new Client({ name: 'proof-421-descriptions', version: '0' });
await client.connect(new StdioClientTransport({ command: 'node', args: [`${root}/dist/drive/index.js`], env: { ...process.env } }));
const tools = (await client.listTools()).tools;
await client.close();

const plain = (s) => (s ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
let differs = 0;
let total = 0;
const compare = (where, served, google) => {
  const s = plain(served);
  const g = plain(google);
  total++;
  let verdict;
  // Google's text with its trailing " Optional." and final period removed, so a served sentence
  // that continues Google's sentence counts as beginning with it.
  const stem = g.replace(/ Optional\.$/, '').replace(/\.$/, '');
  if (s === g) verdict = 'verbatim';
  else if (g && s.startsWith(g)) verdict = `verbatim + added: "${s.slice(g.length).trim()}"`;
  else if (stem && s.startsWith(stem)) verdict = `begins with Google's sentence, then: "${s.slice(stem.length).trim()}"`;
  else {
    verdict = `DIFFERS\n      served: "${s}"\n      google: "${g}"`;
    differs++;
  }
  console.log(`  ${where}: ${verdict}`);
};

const channel = d.schemas.Channel.properties;
const bodyField = { channelId: 'id', address: 'address', token: 'token', expiration: 'expiration' };
for (const [tool, resource, method] of [
  ['watch_changes', 'changes', 'watch'],
  ['watch_file', 'files', 'watch'],
  ['stop_channel', 'channels', 'stop'],
]) {
  const t = tools.find((x) => x.name === tool);
  const m = d.resources[resource].methods[method];
  console.log(`\n${tool}  <-  ${resource}.${method}  (${m.httpMethod} ${m.path}; request ${m.request?.$ref}; response ${m.response?.$ref ?? 'none'})`);
  const source = t._meta['com.simiancraft.google-mcp/source'];
  const page = await fetch(source, { method: 'GET', redirect: 'follow' });
  console.log(`  source ${source} -> HTTP ${page.status}`);
  const inputs = Object.keys(t.inputSchema.properties);
  const required = t.inputSchema.required ?? [];
  const params = m.parameters ?? {};
  const googleRequired = Object.entries(params).filter(([, p]) => p.required).map(([k]) => k);
  console.log(`  required inputs: served ${JSON.stringify(required)}; discovery required parameters ${JSON.stringify(googleRequired)}`);
  if (tool === 'stop_channel') {
    compare('input channelId  (Channel.id)', t.inputSchema.properties.channelId.description, channel.id.description);
    compare('input resourceId (Channel.resourceId)', t.inputSchema.properties.resourceId.description, channel.resourceId.description);
    continue;
  }
  for (const k of inputs) {
    if (k in bodyField) compare(`input ${k}  (Channel.${bodyField[k]})`, t.inputSchema.properties[k].description, channel[bodyField[k]].description);
    else compare(`input ${k}  (parameter)`, t.inputSchema.properties[k].description, params[k]?.description);
  }
  const notExposed = Object.entries(params).filter(([k]) => !inputs.includes(k));
  console.log(`  discovery parameters not exposed as inputs: ${notExposed.map(([k, p]) => (p.deprecated ? `${k} (deprecated)` : k)).join(', ')}`);
  console.log(`  Channel body fields not exposed as inputs: ${Object.keys(channel).filter((k) => !Object.values(bodyField).includes(k)).join(', ')}`);
  for (const k of Object.keys(t.outputSchema.properties)) compare(`output ${k}  (Channel.${k})`, t.outputSchema.properties[k].description, channel[k]?.description);
  console.log(`  served expiration input schema: ${JSON.stringify({ ...t.inputSchema.properties.expiration, description: undefined })}; discovery Channel.expiration: type ${channel.expiration.type}, format ${channel.expiration.format}`);
}
console.log(`\nfields compared: ${total}; fields whose served text does not begin with Google's text: ${differs}`);

// The limits and states the descriptions and COVERAGE.md state, checked against the guide's text.
const html = await (await fetch(`${GUIDE}?hl=en`, { headers: { 'accept-language': 'en-US,en' } })).text();
const text = html
  .replace(/<script[\s\S]*?<\/script>/g, ' ')
  .replace(/<style[\s\S]*?<\/style>/g, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/&#39;|&rsquo;/g, "'")
  .replace(/&quot;/g, '"')
  .replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ');
console.log(`\nguide: ${GUIDE} (${text.length} characters of text)`);
const quote = (label, re) => {
  const hits = [...text.matchAll(re)].map((m) => {
    const from = Math.max(0, m.index - 140);
    return text.slice(from, m.index + m[0].length + 140).trim();
  });
  console.log(`  ${label}: ${hits.length} match(es)`);
  for (const h of hits.slice(0, 3)) console.log(`      "...${h}..."`);
};
quote('default lifetime 3600 seconds', /3600 seconds/g);
quote('maximum 86400 seconds (files)', /86400 seconds/g);
quote('maximum 604800 seconds (changes)', /604800 seconds/g);
quote('channel id maximum length 64', /Maximum length: 64 characters/g);
quote('token maximum length 256', /Maximum length: 256 characters/g);
quote('HTTPS required', /HTTPS (?:address|URL|server)/gi);
quote('params.ttl', /ttl/g);
quote('resource state on a changes channel', /X-Goog-Resource-State: \w+/g);
quote('resource state table values', /sync , add , remove , update , trash , untrash , or change|\bsync\b[^.]{0,80}\bchange\b/g);
quote('acknowledging status codes', /200 , 201 , 202 , 204 , or 102/g);
quote('no automatic renewal', /no automatic way to renew/gi);
quote('X-Goog-Changed values', /content , parents , children , or permissions|content, parents, children, or permissions/g);
