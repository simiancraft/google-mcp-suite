// Compare the descriptions the built Drive server serves for get_start_page_token and
// list_changes against Google's public Drive v3 discovery document, field by field.
// No Google account call is made: tools/list only, plus the public discovery URL.
//
// usage: node transcription.mjs <repo-root>     env: GOOGLE_MCP_ACCOUNT (any configured label)
const [root] = process.argv.slice(2);
const { Client } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${root}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);

const DISCOVERY = 'https://www.googleapis.com/discovery/v1/apis/drive/v3/rest';
const d = await (await fetch(DISCOVERY)).json();
console.log(`discovery: ${DISCOVERY} revision ${d.revision}`);

const client = new Client({ name: 'proof-420-transcription', version: '0' });
await client.connect(new StdioClientTransport({ command: 'node', args: [`${root}/dist/drive/index.js`], env: { ...process.env } }));
const tools = (await client.listTools()).tools;
await client.close();

const plain = (s) => (s ?? '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
let differs = 0;
const compare = (where, served, google) => {
  const s = plain(served);
  const g = plain(google);
  let verdict;
  if (s === g) verdict = 'verbatim';
  else if (s.startsWith(g)) verdict = `verbatim + added: "${s.slice(g.length).trim()}"`;
  else {
    verdict = `DIFFERS\n      served: "${s}"\n      google: "${g}"`;
    differs++;
  }
  console.log(`  ${where}: ${verdict}`);
};

const methods = d.resources.changes.methods;
for (const [tool, method, response] of [
  ['get_start_page_token', 'getStartPageToken', 'StartPageToken'],
  ['list_changes', 'list', 'ChangeList'],
]) {
  const t = tools.find((x) => x.name === tool);
  const m = methods[method];
  console.log(`\n${tool}  <-  changes.${method}  (${m.httpMethod} ${m.path})`);
  const source = t._meta['com.simiancraft.google-mcp/source'];
  const head = await fetch(source, { method: 'GET', redirect: 'follow' });
  console.log(`  source ${source} -> HTTP ${head.status}`);
  const inputs = Object.keys(t.inputSchema.properties);
  const required = t.inputSchema.required ?? [];
  const googleRequired = Object.entries(m.parameters).filter(([, p]) => p.required).map(([k]) => k);
  console.log(`  required inputs: served ${JSON.stringify(required)}; discovery ${JSON.stringify(googleRequired)}`);
  for (const k of inputs) compare(`input ${k}`, t.inputSchema.properties[k].description, m.parameters[k]?.description);
  const notExposed = Object.entries(m.parameters).filter(([k]) => !inputs.includes(k));
  console.log(`  discovery parameters not exposed as inputs: ${notExposed.map(([k, p]) => (p.deprecated ? `${k} (deprecated)` : k)).join(', ')}`);
  const out = t.outputSchema.properties;
  const g = d.schemas[response].properties;
  for (const k of Object.keys(out)) compare(`output ${k}`, out[k].description, g[k]?.description);
  if (tool === 'list_changes') {
    const item = out.changes.items.properties;
    const c = d.schemas.Change.properties;
    for (const k of Object.keys(item)) compare(`Change.${k}`, item[k].description, c[k]?.description);
    console.log(`  Change fields in discovery not projected: ${Object.keys(c).filter((k) => !(k in item)).join(', ')}`);
    console.log(`  Change.changeType enum served: ${JSON.stringify(item.changeType.enum)}`);
    console.log(`  discovery pageSize bounds: minimum ${m.parameters.pageSize.minimum}, maximum ${m.parameters.pageSize.maximum}, default ${m.parameters.pageSize.default}; served pageSize schema: ${JSON.stringify({ ...t.inputSchema.properties.pageSize, description: undefined })}`);
    console.log(`  discovery includeRemoved default: ${m.parameters.includeRemoved.default}`);
  }
}
console.log(`\nfields whose served text does not begin with Google's text: ${differs}`);
