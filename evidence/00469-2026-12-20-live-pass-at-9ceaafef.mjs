// Live pass through the built stdio servers on a disposable spreadsheet (a dedicated test
// account only). An MCP client speaks to `node <checkout>/dist/sheets/index.js`; everything is
// a tools/call on the served surface. The spreadsheet is created by the pass (create_spreadsheet)
// and permanently deleted by it at the end (the built Drive server's delete_file, then reads through
// Drive and Sheets that must fail). It logs no header, token, or account address.
// Run: GOOGLE_MCP_ACCOUNT=<test account label> node live-pass.mjs <checkout, built at the commit under proof>
import { execFileSync } from 'node:child_process';
const [checkout] = process.argv.slice(2);
if (!checkout || !process.env.GOOGLE_MCP_ACCOUNT) throw new Error('usage: GOOGLE_MCP_ACCOUNT=<label> node live-pass.mjs <checkout>');
const { Client } = await import(`${checkout}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${checkout}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const say = (s) => console.log(s);
const j = (v) => JSON.stringify(v);
async function connect(service) {
  const transport = new StdioClientTransport({ command: 'node', args: [`${checkout}/dist/${service}/index.js`], env: process.env, stderr: 'pipe' });
  const client = new Client({ name: 'live-pass', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}
let n = 0;
async function call(client, label, name, args) {
  const out = await client.callTool({ name, arguments: args });
  say(`\n### ${++n}. ${label}`);
  say(`tools/call ${name}`);
  say(`arguments: ${j(args)}`);
  if (out.isError) say(`result: isError true, content ${j(out.content)}, structuredContent ${j(out.structuredContent)}`);
  else say(`result: structuredContent ${j(out.structuredContent)}`);
  return out;
}

const sheets = await connect('sheets');
say('# Live pass: update_spreadsheet and duplicate_sheet through the built Sheets stdio server');
say(`captured: ${new Date().toISOString()}; commit ${execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim()}; account: the dedicated test account; transport: MCP over stdio to node dist/sheets/index.js`);
const listed = (await sheets.listTools()).tools;
say(`tools/list: ${listed.length} entries; update_spreadsheet entries: ${listed.filter((t) => t.name === 'update_spreadsheet').length}; duplicate_sheet entries: ${listed.filter((t) => t.name === 'duplicate_sheet').length}`);

const created = await sheets.callTool({ name: 'create_spreadsheet', arguments: { title: 'proof-469 disposable' } });
const id = created.structuredContent?.spreadsheetId;
if (!id) throw new Error(`create_spreadsheet failed: ${j(created.content)}`);
say(`created disposable spreadsheet ${id} (create_spreadsheet)`);
async function state(label) {
  const out = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id } });
  const s = out.structuredContent ?? {};
  say(`${label}: title ${j(s.properties?.title)}; sheets ${j((s.sheets ?? []).map((sheet) => `${sheet.index}:${sheet.sheetId}:${sheet.title}`))}`);
}
let drive;
try {
  await state('state (get_spreadsheet; index:sheetId:title)');

  say('\n## The raw batch');
  await call(sheets, 'a mixed ordered batch: a curated kind (addSheet), a kind no purpose-named operation sends (addTable), and duplicateSheet; requests 2 and 3 name the sheet request 1 creates', 'update_spreadsheet', {
    spreadsheetId: id,
    requests: [
      { addSheet: { properties: { sheetId: 469, title: 'made-by-request-1' } } },
      { addTable: { table: { name: 'Orders', range: { sheetId: 469, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 2 }, columnProperties: [{ columnIndex: 0, columnName: 'Item', columnType: 'TEXT' }, { columnIndex: 1, columnName: 'Qty', columnType: 'DOUBLE' }] } } },
      { duplicateSheet: { sourceSheetId: 469, newSheetId: 4690, newSheetName: 'copy-by-raw-batch' } },
    ],
  });
  await state('state after');

  say('\n## The purpose-named edit, beside it');
  await call(sheets, 'duplicate_sheet with its own arguments', 'duplicate_sheet', { spreadsheetId: id, sourceSheetId: 469, newSheetId: 4691, newSheetName: 'copy-by-duplicate_sheet' });
  await state('state after');
  await call(sheets, 'duplicate_sheet given the raw tool\'s argument shape, refused locally', 'duplicate_sheet', { spreadsheetId: id, requests: [{ duplicateSheet: { sourceSheetId: 469 } }] });
  await state('state after');

  say('\n## Refusals');
  await call(sheets, 'one empty request object', 'update_spreadsheet', { spreadsheetId: id, requests: [{}] });
  await call(sheets, 'a valid addSheet followed by a misspelled kind (nothing may be applied)', 'update_spreadsheet', { spreadsheetId: id, requests: [{ addSheet: { properties: { title: 'must-not-exist' } } }, { insertDimention: { range: { sheetId: 0 } } }] });
  await state('state after');
  await call(sheets, 'a misspelled wrapper key (writeControll), refused locally', 'update_spreadsheet', { spreadsheetId: id, requests: [{ addSheet: { properties: { title: 'must-not-exist-2' } } }], writeControll: { requiredRevisionId: 'x' } });
  await call(sheets, 'the purpose-named operation\'s argument shape given to the raw tool, refused locally', 'update_spreadsheet', { spreadsheetId: id, sourceSheetId: 469 });
  await state('state after the refusals');
} finally {
  say('\n## Cleanup');
  drive = await connect('drive');
  const del = await drive.callTool({ name: 'delete_file', arguments: { fileId: id } });
  say(`drive delete_file ${id}: ${del.isError ? `isError ${j(del.content)}` : j(del.structuredContent)}`);
  const gone = await drive.callTool({ name: 'get_file_metadata', arguments: { fileId: id } });
  say(`drive get_file_metadata afterwards: ${gone.isError ? `isError ${j(gone.content)}` : `STILL PRESENT ${j(gone.structuredContent)}`}`);
  // The Sheets API can keep answering for a few seconds after Drive has deleted the file.
  const started = Date.now();
  for (let attempt = 1; attempt <= 20; attempt++) {
    const again = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id } });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (again.isError) {
      say(`sheets get_spreadsheet afterwards (read ${attempt}, ${seconds} s after the delete was confirmed by Drive): isError ${j(again.content)}`);
      break;
    }
    say(`sheets get_spreadsheet afterwards (read ${attempt}, ${seconds} s): still readable`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  await drive.close();
  await sheets.close();
}
