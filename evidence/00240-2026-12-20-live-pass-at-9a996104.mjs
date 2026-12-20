// Live pass through the built stdio servers on a disposable spreadsheet (a dedicated test
// account only). An MCP client speaks to `node <checkout>/dist/sheets/index.js` at the head and
// at the base; everything is a tools/call on the served surface. The spreadsheet is created by
// the pass (create_spreadsheet) and permanently deleted by it at the end (the built Drive server's
// delete_file, then reads through Drive and Sheets that must fail). It logs no header, token, or
// account address.
// Run: GOOGLE_MCP_ACCOUNT=<test account label> node live-pass.mjs <head checkout> <base checkout>
// Both checkouts must be built (`bun run build`).
import { execFileSync } from 'node:child_process';
const [head, base] = process.argv.slice(2);
if (!head || !base || !process.env.GOOGLE_MCP_ACCOUNT) throw new Error('usage: GOOGLE_MCP_ACCOUNT=<label> node live-pass.mjs <head> <base>');
const { Client } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/index.js`);
const { StdioClientTransport } = await import(`${head}/node_modules/@modelcontextprotocol/sdk/dist/esm/client/stdio.js`);
const { default: Ajv2020 } = await import(`${head}/node_modules/ajv/dist/2020.js`);
const Ajv = Ajv2020.default ?? Ajv2020;
const say = (s) => console.log(s);
const j = (v) => JSON.stringify(v);
const canon = (value) => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v);
const commit = (checkout) => execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD']).toString().trim();
async function connect(checkout, service) {
  const transport = new StdioClientTransport({ command: 'node', args: [`${checkout}/dist/${service}/index.js`], env: process.env, stderr: 'pipe' });
  const client = new Client({ name: 'live-pass', version: '0' }, { capabilities: {} });
  await client.connect(transport);
  return client;
}
let failures = 0;
const check = (label, ok, detail = '') => {
  if (!ok) failures++;
  say(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  ${detail}` : ''}`);
};

const sheets = await connect(head, 'sheets');
const before = await connect(base, 'sheets');
say('# Live pass: get_values, update_values, and update_formulas through the built Sheets stdio server');
say(`captured: ${new Date().toISOString()}; head ${commit(head)}; base ${commit(base)}; account: the dedicated test account; transport: MCP over stdio to node dist/sheets/index.js`);
const listed = (await sheets.listTools()).tools;
const listedBase = (await before.listTools()).tools;
say(`head tools/list: ${listed.length} entries; base tools/list: ${listedBase.length} entries`);
const ajv = new Ajv({ strict: false });
const validators = new Map(listed.filter((t) => t.outputSchema).map((t) => [t.name, ajv.compile(t.outputSchema)]));

let n = 0;
// One tools/call, printed whole. For a head call that succeeds, the result is checked against the
// outputSchema the head listed for that name.
async function call(label, name, args, client = sheets) {
  const side = client === sheets ? 'head' : 'base';
  const out = await client.callTool({ name, arguments: args });
  say(`\n### ${++n}. ${label}`);
  say(`tools/call ${name} (${side})`);
  say(`arguments: ${j(args)}`);
  if (out.isError) say(`result: isError true, content ${j(out.content)}`);
  else {
    say(`result: structuredContent ${j(out.structuredContent)}`);
    if (side === 'head') {
      const validate = validators.get(name);
      const ok = validate(out.structuredContent);
      check(`the result conforms to the listed outputSchema of ${name}`, ok, ok ? '' : j(validate.errors));
    }
  }
  return out;
}
const values = (out) => out.structuredContent?.values;
const refused = (out, word) => out.isError === true && j(out.content).includes(word);

const created = await sheets.callTool({ name: 'create_spreadsheet', arguments: { title: 'proof-240 disposable' } });
const id = created.structuredContent?.spreadsheetId;
if (!id) throw new Error(`create_spreadsheet failed: ${j(created.content)}`);
say(`created disposable spreadsheet ${id} (create_spreadsheet)`);
// What a cell holds as entered: a string, a number, a boolean, or a formula. Read with the
// update_cells counterpart on the read side, get_spreadsheet with grid data.
async function entered(range) {
  const out = await sheets.callTool({ name: 'get_spreadsheet', arguments: { spreadsheetId: id, includeGridData: true, ranges: [range] } });
  if (out.isError) return `isError ${j(out.content)}`;
  const rows = out.structuredContent?.sheets?.[0]?.data?.[0]?.rowData ?? [];
  return rows.map((row) => (row.values ?? []).map((cell) => cell.userEnteredValue ?? null));
}
let drive;
try {
  say('\n## A. Round trip: update_values writes a range and get_values reads it back');
  const grid = [['Name', 'Score', 'Active', 'Note'], ['Ada', 100, true, 'x']];
  const w1 = await call('write a 2 by 4 grid of a string, a number, and a boolean per row', 'update_values', { spreadsheetId: id, range: 'Sheet1!A1:D2', values: grid });
  check('content carries the REST UpdateValuesResponse counts', w1.structuredContent?.content?.updatedCells === 8 && w1.structuredContent?.content?.updatedRows === 2 && w1.structuredContent?.content?.updatedColumns === 4 && w1.structuredContent?.content?.updatedRange === 'Sheet1!A1:D2' && w1.structuredContent?.content?.spreadsheetId === id);
  say(`content keys: ${j(Object.keys(w1.structuredContent?.content ?? {}))}`);
  check('content has no status key (REST sends none)', !('status' in (w1.structuredContent?.content ?? {})));
  const r1 = await call('read the same range', 'get_values', { spreadsheetId: id, range: 'Sheet1!A1:D2' });
  check('get_values returns range and values only', j(Object.keys(r1.structuredContent).sort()) === j(['range', 'values']));
  check('the values come back by row, as the sheet displays them', j(values(r1)) === j([['Name', 'Score', 'Active', 'Note'], ['Ada', '100', 'TRUE', 'x']]));
  const r1u = await call('read it through the REST method, unformatted, to see the stored types', 'rest_get_values', { spreadsheetId: id, range: 'Sheet1!A1:D2', valueRenderOption: 'UNFORMATTED_VALUE' });
  check('the stored cells are the values that were sent, types kept', j(values(r1u)) === j(grid));

  say('\n## B. One string, written as a literal and as a formula');
  await call('operands', 'update_values', { spreadsheetId: id, range: 'Sheet1!A4:B4', values: [[2, 3]] });
  await call('the string "=A4+B4" through update_values', 'update_values', { spreadsheetId: id, range: 'Sheet1!C4', values: [['=A4+B4']] });
  await call('the same string through update_formulas', 'update_formulas', { spreadsheetId: id, range: 'Sheet1!D4', formulas: [['=A4+B4']] });
  const r2 = await call('read the row', 'get_values', { spreadsheetId: id, range: 'Sheet1!A4:D4' });
  check('update_values left the string as text and update_formulas evaluated it', j(values(r2)) === j([['2', '3', '=A4+B4', '5']]));
  const e2 = await entered('Sheet1!C4:D4');
  say(`\nas entered (get_spreadsheet with includeGridData, userEnteredValue of C4 and D4): ${j(e2)}`);
  check('C4 holds a string value and D4 holds a formula value', j(e2) === j([[{ stringValue: '=A4+B4' }, { formulaValue: '=A4+B4' }]]));

  say('\n## C. Typed text: update_values stores it as given, the REST method with USER_ENTERED parses it');
  const typed = [['2026-01-02', '007', '1,000', 'TRUE']];
  await call('typed text through update_values', 'update_values', { spreadsheetId: id, range: 'Sheet1!A6:D6', values: typed });
  await call('the same row through rest_update_values with USER_ENTERED', 'rest_update_values', { spreadsheetId: id, range: 'Sheet1!A7:D7', values: typed, valueInputOption: 'USER_ENTERED' });
  const r3 = await call('read both rows unformatted', 'rest_get_values', { spreadsheetId: id, range: 'Sheet1!A6:D7', valueRenderOption: 'UNFORMATTED_VALUE' });
  check('row 6 (update_values) is the four strings as sent', j(values(r3)?.[0]) === j(typed[0]));
  check('row 7 (USER_ENTERED) was parsed into a date serial, two numbers, and a boolean', values(r3)?.[1]?.slice(0, 3).every((v) => typeof v === 'number') && values(r3)?.[1]?.[3] === true, j(values(r3)?.[1]));

  say('\n## D. null skips a cell and an empty string clears it, in both write tools');
  await call('four cells to act on', 'update_values', { spreadsheetId: id, range: 'Sheet1!A9:D9', values: [['keep', 'clear', 'keep', 'clear']] });
  await call('update_values with [null, ""] over A9:B9', 'update_values', { spreadsheetId: id, range: 'Sheet1!A9:B9', values: [[null, '']] });
  await call('update_formulas with [null, ""] over C9:D9', 'update_formulas', { spreadsheetId: id, range: 'Sheet1!C9:D9', formulas: [[null, '']] });
  const r4 = await call('read the row', 'get_values', { spreadsheetId: id, range: 'Sheet1!A9:D9' });
  check('A9 and C9 kept their value; B9 is empty and the cleared trailing D9 is not returned', j(values(r4)) === j([['keep', '', 'keep']]));
  const e4 = await entered('Sheet1!A9:D9');
  say(`\nas entered, A9 to D9: ${j(e4)}`);

  say('\n## E. An empty range');
  const r5 = await call('read a range nothing was written to', 'get_values', { spreadsheetId: id, range: 'Sheet1!F20:G21' });
  check('values is absent for an empty range', r5.isError !== true && !('values' in r5.structuredContent) && typeof r5.structuredContent.range === 'string');

  say('\n## F. Calls refused by this server before a request is sent; each aims at Sheet1!A11:B12, which must stay empty');
  const target = 'Sheet1!A11';
  const f1 = await call('get_values with a REST option', 'get_values', { spreadsheetId: id, range: 'Sheet1!A1:D2', majorDimension: 'COLUMNS' });
  check('refused, naming majorDimension', refused(f1, 'majorDimension'));
  const f2 = await call('update_values with the argument the former contract required', 'update_values', { spreadsheetId: id, range: target, values: [['must-not-be-written']], valueInputOption: 'USER_ENTERED' });
  check('refused, naming valueInputOption', refused(f2, 'valueInputOption'));
  const f3 = await call('update_values given a formulas field', 'update_values', { spreadsheetId: id, range: target, formulas: [['=1+1']] });
  check('refused', f3.isError === true);
  const f4 = await call('update_formulas given a number in the second row', 'update_formulas', { spreadsheetId: id, range: 'Sheet1!A11:A12', formulas: [['=1+1'], [100]] });
  check('refused whole: the valid first row is not written either', f4.isError === true);
  const f5 = await call('update_formulas given plain text', 'update_formulas', { spreadsheetId: id, range: target, formulas: [['must-not-be-written']] });
  check('refused', f5.isError === true);
  const f6 = await call('update_formulas given a formula behind a leading space', 'update_formulas', { spreadsheetId: id, range: target, formulas: [[' =1+1']] });
  check('refused', f6.isError === true);
  const f7 = await call('update_formulas given a formula written with a leading +', 'update_formulas', { spreadsheetId: id, range: target, formulas: [['+1+1']] });
  check('refused', f7.isError === true);
  const f8 = await call('update_formulas given a values field', 'update_formulas', { spreadsheetId: id, range: target, values: [['=1+1']] });
  check('refused', f8.isError === true);
  const f9 = await call('read the target range afterwards', 'get_values', { spreadsheetId: id, range: 'Sheet1!A11:B12' });
  check('nothing was written by any refused call', f9.isError !== true && !('values' in f9.structuredContent));

  say('\n## G. Errors from Google arrive as tool errors');
  const g1 = await call('get_values on a sheet that does not exist', 'get_values', { spreadsheetId: id, range: 'NoSuchSheet!A1:B2' });
  check('isError true', g1.isError === true);
  const g2 = await call('update_values with more data than a bounded range holds', 'update_values', { spreadsheetId: id, range: 'Sheet1!A13:A13', values: [[1, 2], [3, 4]] });
  check('isError true', g2.isError === true);
  const g2b = await call('the same grid to a one-cell range with no end: Google treats it as the top-left anchor', 'update_values', { spreadsheetId: id, range: 'Sheet1!A13', values: [[1, 2], [3, 4]] });
  check('written from the anchor; content reports the range Google wrote', g2b.structuredContent?.content?.updatedRange === 'Sheet1!A13:B14');
  const g3 = await call('update_formulas on a sheet that does not exist', 'update_formulas', { spreadsheetId: id, range: 'NoSuchSheet!A1', formulas: [['=1+1']] });
  check('isError true', g3.isError === true);

  say('\n## H. The former contracts: the base server\'s get_values and update_values beside the head server\'s rest_get_values and rest_update_values, same arguments');
  const writeArgs = { spreadsheetId: id, range: 'Sheet1!A15:C15', values: [['=1+1', '2026-01-02', 'text']], valueInputOption: 'USER_ENTERED', includeValuesInResponse: true, responseValueRenderOption: 'UNFORMATTED_VALUE' };
  const hb = await call('the base contract of update_values', 'update_values', writeArgs, before);
  const hh = await call('the same arguments to rest_update_values at the head', 'rest_update_values', writeArgs);
  check('the two results are equal', hb.isError !== true && canon(hb.structuredContent) === canon(hh.structuredContent));
  const readArgs = { spreadsheetId: id, range: 'Sheet1!A1:D15', majorDimension: 'COLUMNS', valueRenderOption: 'FORMULA' };
  const gb = await call('the base contract of get_values, by column, formula source', 'get_values', readArgs, before);
  const gh = await call('the same arguments to rest_get_values at the head', 'rest_get_values', readArgs);
  check('the two results are equal', gb.isError !== true && canon(gb.structuredContent) === canon(gh.structuredContent));
  const plainArgs = { spreadsheetId: id, range: 'Sheet1!A1:D2' };
  const pb = await call('a base get_values call that sent only the ID and the range', 'get_values', plainArgs, before);
  const ph = await call('the same call to get_values at the head', 'get_values', plainArgs);
  const { majorDimension, ...rest } = pb.structuredContent ?? {};
  check('the head result is the base result without majorDimension', majorDimension === 'ROWS' && canon(rest) === canon(ph.structuredContent));
  const hx = await call('the base update_values arguments sent to update_values at the head', 'update_values', writeArgs);
  check('refused, naming an argument the tool does not take; none is reinterpreted', hx.isError === true && /valueInputOption|includeValuesInResponse|responseValueRenderOption/.test(j(hx.content)));
} finally {
  say('\n## Cleanup');
  drive = await connect(head, 'drive');
  const del = await drive.callTool({ name: 'delete_file', arguments: { fileId: id } });
  say(`drive delete_file ${id}: ${del.isError ? `isError ${j(del.content)}` : j(del.structuredContent)}`);
  const gone = await drive.callTool({ name: 'get_file_metadata', arguments: { fileId: id } });
  say(`drive get_file_metadata afterwards: ${gone.isError ? `isError ${j(gone.content)}` : `STILL PRESENT ${j(gone.structuredContent)}`}`);
  check('Drive no longer has the file', gone.isError === true);
  // The Sheets API can keep answering for a few seconds after Drive has deleted the file.
  const started = Date.now();
  let unreadable = false;
  for (let attempt = 1; attempt <= 20; attempt++) {
    const again = await sheets.callTool({ name: 'get_values', arguments: { spreadsheetId: id, range: 'Sheet1!A1' } });
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (again.isError) {
      say(`sheets get_values afterwards (read ${attempt}, ${seconds} s after the delete was confirmed by Drive): isError ${j(again.content)}`);
      unreadable = true;
      break;
    }
    say(`sheets get_values afterwards (read ${attempt}, ${seconds} s): still readable`);
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  check('Sheets no longer reads the spreadsheet', unreadable);
  await drive.close();
  await before.close();
  await sheets.close();
}
say(`\n${failures} FAIL lines.`);
process.exit(failures ? 1 : 0);
