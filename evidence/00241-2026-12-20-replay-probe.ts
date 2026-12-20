// Read-only, no network: what the server does with each insert and copy operation when the first
// call dies on a dead refresh token (invalid_grant) and the token on disk has since been renewed.
// The real Sheets service definition is served over an in-memory MCP transport; only its client
// factory is replaced: the first client it builds throws invalid_grant from every call, and the
// second records the REST call and answers.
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
  const sent: string[] = [];
  const die = async () => { throw invalidGrant(); };
  const dead = { spreadsheets: { batchUpdate: die, sheets: { copyTo: die } } };
  const renewed = {
    spreadsheets: {
      batchUpdate: async (p: { spreadsheetId: string }) => { sent.push('batchUpdate'); return { data: { spreadsheetId: p.spreadsheetId, replies: [{}] } }; },
      sheets: { copyTo: async () => { sent.push('copyTo'); return { data: { sheetId: 42, title: 'Copy of Data', index: 1, sheetType: 'GRID' } }; } },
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
const range = { sheetId: 0, dimension: 'ROWS', startIndex: 2, endIndex: 4 };
const copy = { spreadsheetId: 'SRC', sheetId: 0, destinationSpreadsheetId: 'DST' };
for (const [name, args] of [
  ['insert_dimension', { spreadsheetId: 'SS', ...range }],
  ['rest_insert_dimension', { spreadsheetId: 'SS', range }],
  ['copy_sheet_to_another_spreadsheet', copy],
  ['copy_sheet', copy],
] as const) {
  const { out, sent, built } = await probe(name, args);
  check(`${name} is not sent a second time; the caller is told to retry`, out.isError === true && sent.length === 0 && built === 2 && JSON.stringify(out.content).includes(`retry ${name}`));
}
console.log(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
