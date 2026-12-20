// Read-only, no network: what the server does with an append or a batch clear when the first call
// dies on a dead refresh token (invalid_grant) and the token on disk has since been renewed.
// The real Sheets service definition is served over an in-memory MCP transport; only its client
// factory is replaced: the first client it builds throws invalid_grant from every values call, and
// the second records the REST call and answers. Each name the checkout serves is probed; a name it
// does not serve is reported as absent.
// Run: bun run replay-probe.ts <checkout>
import { execFileSync } from 'node:child_process';
const [repo] = process.argv.slice(2);
if (!repo) throw new Error('usage: <checkout>');
const { Client } = await import(`${repo}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { InMemoryTransport } = await import(`${repo}/node_modules/@modelcontextprotocol/sdk/dist/esm/inMemory.js`);
const { server } = await import(`${repo}/src/lib/server.ts`);
const { service } = await import(`${repo}/src/sheets/service.ts`);
process.env['GOOGLE_MCP_ACCOUNT'] = 'probe';
const invalidGrant = () => Object.assign(new Error('invalid_grant'), { response: { data: { error: 'invalid_grant' } } });
async function probe(name: string, args: Record<string, unknown>) {
  if (!(name in service.operations)) {
    console.log(`\n### ${name}: not served at this commit`);
    return;
  }
  const sent: string[] = [];
  const dead = { spreadsheets: { values: { append: async () => { throw invalidGrant(); }, batchClear: async () => { throw invalidGrant(); } } } };
  const renewed = {
    spreadsheets: {
      values: {
        append: async (p: { range: string }) => { sent.push('append'); return { data: { spreadsheetId: 'SS', tableRange: p.range, updates: { spreadsheetId: 'SS', updatedRange: p.range, updatedRows: 1, updatedColumns: 1, updatedCells: 1 } } }; },
        batchClear: async (p: { requestBody: { ranges: string[] } }) => { sent.push('batchClear'); return { data: { spreadsheetId: 'SS', clearedRanges: p.requestBody.ranges } }; },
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
  const replayed = out.isError !== true && sent.length === 1 && built === 2;
  const handedBack = out.isError === true && sent.length === 0 && built === 2 && JSON.stringify(out.content).includes(`retry ${name}`);
  console.log(`\n### ${name}  (readOnlyHint ${hints.readOnlyHint}, idempotentHint ${hints.idempotentHint})`);
  console.log(`clients built: ${built}; REST calls that reached the renewed client: ${JSON.stringify(sent)}`);
  console.log(out.isError ? `result: isError true, ${JSON.stringify(out.content)}` : `result: ${JSON.stringify(out.structuredContent)}`);
  console.log(`outcome: ${replayed ? 'REPLAYED once on the renewed client; the call succeeds' : handedBack ? 'NOT SENT a second time; the caller is told to retry' : 'NEITHER (unexpected)'}`);
  console.log(`${(hints.idempotentHint ? replayed : handedBack) ? 'PASS' : 'FAIL'}  the outcome follows idempotentHint ${hints.idempotentHint}`);
}
console.log(`# What happens to one call when the first attempt dies on invalid_grant, at ${execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD']).toString().trim()}`);
console.log(`captured: ${new Date().toISOString()}`);
const append = { spreadsheetId: 'SS', range: 'Sheet1!A1', values: [['x']] };
const clear = { spreadsheetId: 'SS', ranges: ['Sheet1!A1:B2', 'Sheet1!D1:E2'] };
const servedAsTool = (name: string) => service.operations[name]?.source?.includes('/mcp/tools_list/');
await probe('append_values', servedAsTool('append_values') ? append : { ...append, valueInputOption: 'RAW' });
await probe('batch_clear_values', clear);
await probe('rest_append_values', { ...append, valueInputOption: 'RAW' });
await probe('rest_batch_clear_values', clear);
