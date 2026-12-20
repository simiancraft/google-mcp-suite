// Read-only, no network: what the server does with each values operation when the first call dies
// on a dead refresh token (invalid_grant) and the token on disk has since been renewed.
// The real Sheets service definition is served over an in-memory MCP transport; only its client
// factory is replaced: the first client it builds throws invalid_grant from every values call, and
// the second records the REST call and answers.
// Run: bun run replay-probe.ts <checkout>
import { execFileSync } from 'node:child_process';
const [repo] = process.argv.slice(2);
if (!repo) throw new Error('usage: <checkout>');
const { Client } = await import(`${repo}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { InMemoryTransport } = await import(`${repo}/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js`);
const { server } = await import(`${repo}/src/lib/server.ts`);
const { service } = await import(`${repo}/src/sheets/service.ts`);
process.env['GOOGLE_MCP_ACCOUNT'] = 'probe';
let failures = 0;
const check = (label: string, ok: boolean) => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}`);
};
const invalidGrant = () => Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });
async function probe(name: string, args: Record<string, unknown>) {
  const sent: { method: string; valueInputOption?: unknown }[] = [];
  const dead = { spreadsheets: { values: { get: async () => { throw invalidGrant(); }, update: async () => { throw invalidGrant(); } } } };
  const renewed = {
    spreadsheets: {
      values: {
        get: async (p: { range: string }) => { sent.push({ method: 'get' }); return { data: { range: p.range, majorDimension: 'ROWS', values: [['x']] } }; },
        update: async (p: { range: string; valueInputOption: string }) => { sent.push({ method: 'update', valueInputOption: p.valueInputOption }); return { data: { spreadsheetId: 'SS', updatedRange: p.range, updatedRows: 1, updatedColumns: 1, updatedCells: 1 } }; },
      },
    },
  };
  const builds = [dead, renewed];
  let built = 0;
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server({ ...service, client: async () => { built++; return builds.shift() ?? renewed; }, transport: serverTransport });
  const mcp = new Client({ name: 'replay-probe', version: '0' });
  await mcp.connect(clientTransport);
  const hints = (await mcp.listTools()).tools.find((t: { name: string }) => t.name === name).annotations;
  const out = await mcp.callTool({ name, arguments: args });
  await mcp.close();
  console.log(`\n### ${name}  (readOnlyHint ${hints.readOnlyHint}, idempotentHint ${hints.idempotentHint})`);
  console.log(`clients built: ${built}; REST calls that reached the renewed client: ${JSON.stringify(sent)}`);
  console.log(out.isError ? `result: isError true, ${JSON.stringify(out.content)}` : `result: ${JSON.stringify(out.structuredContent)}`);
  return { out, sent, built };
}
console.log(`# What happens to one call when the first attempt dies on invalid_grant, at ${execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim()}`);
console.log(`captured: ${new Date().toISOString()}`);
const base = { spreadsheetId: 'SS', range: 'Sheet1!A1' };
for (const [name, args] of [
  ['update_values', { ...base, values: [['x']] }],
  ['update_formulas', { ...base, formulas: [['=1+1']] }],
] as const) {
  const { out, sent, built } = await probe(name, args);
  check(`${name} is not sent a second time; the caller is told to retry`, out.isError === true && sent.length === 0 && built === 2 && JSON.stringify(out.content).includes(`retry ${name}`));
}
for (const [name, args] of [
  ['rest_update_values', { ...base, values: [['x']], valueInputOption: 'RAW' }],
  ['get_values', base],
  ['rest_get_values', base],
] as const) {
  const { out, sent, built } = await probe(name, args);
  check(`${name} is replayed once on the renewed client and succeeds`, out.isError !== true && sent.length === 1 && built === 2);
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
